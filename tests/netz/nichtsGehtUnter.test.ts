// Safety net: no answer goes under. What a person or an employer answers is read by a rule, a hint, an
// exclusion or the payroll mapping, or a reason says why a person reading the document is enough (a);
// the hand-over to the payroll program writes it or names it as not written (b); two answers that
// cannot both be true are reported (c). What is expected comes from the law and from what the app
// promises, never from what it returns: a red test is a defect to fix, not a value to adapt.
//
// NETZ=weit runs every mapped version in every kind of employment, every pair of options one role
// takes over from another, and whether a rule that reads an answer ever acts on it. NETZ_TEIL=1/6
// takes a sixth of the grid of the hand-over, so that a run stays at about a minute.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { derive, proposalLine, RARE_CASE } from '../../src/logic/derivations';
import { mappingFor, parseExportMappings, type ExportMapping } from '../../src/logic/exportMapping';
import { fieldsById, takenOverValue } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { buildLugImport, neededInputs, type LugImport } from '../../src/logic/lugImport';
import type { FieldDefinition, FieldValue, Questionnaire } from '../../src/logic/model';
import { optionsOf } from '../../src/logic/options';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  newestPublished,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import {
  everyAnswer,
  fill,
  messages,
  notAsked,
  opening,
  unreadFields,
  visibleIn,
  type Answers,
  type Cast,
} from '../support/nichtsGehtUnter';
import {
  AUSTRITT,
  CASES,
  DIENSTWAGEN,
  EIGENBELEG,
  nextTo,
  SOFORTMELDUNG,
  type CaseName,
} from '../support/nichtsGehtUnterFaelle';
import { PAYROLL_NEEDS, READ_BY_PEOPLE } from '../support/nichtsGehtUnterListen';

const WIDE = process.env['NETZ'] === 'weit';
const FILE = join(__dirname, '..', '..', 'config', 'export.local.json');
// The mapping of this machine (gitignored); without it the parts that need it are skipped, which is
// not a pass. No message of this file names a field of the payroll program.
const HAS_FILE = existsSync(FILE);
const parsed = parseExportMappings(HAS_FILE ? JSON.parse(readFileSync(FILE, 'utf8')) : []);
const mappings = parsed.ok ? parsed.mappings : [];
const mappingOf = (form: RegisteredForm) => mappings.find((m) => mappingFor(m, form.definition));
const MAPPED = ['personalfragebogen', 'sofortmeldung'];

const allForms = [DRAFTS_DIR, FORMS_DIR]
  .flatMap((dir) => definitionFiles(dir))
  .map((file) => registeredFrom(readJson(file.path)));
const formIds = [...new Set(allForms.map((form) => form.definition.id))].sort();
const drafts = new Map(
  definitionFiles(DRAFTS_DIR).map((file) => [file.folder, registeredFrom(readJson(file.path))]),
);
const newest = (id: string) => drafts.get(id) ?? newestPublished(id);

/** "field" or "field[a,b]"; a column as "table.column". */
const nameOf = ({ id, options }: { id: string; options: string[] }) =>
  options.length === 0 ? id : `${id}[${options.join(',')}]`;
/** The question an unread answer belongs to: the table of a column. */
const questionOf = (name: string) => name.split(/[.[]/)[0] ?? name;

// The newest state of each form: its draft, else its newest published version. A published version is
// frozen, so what its draft already reads (or no longer asks) is on the way and not reported again.
describe('(a) every field is read, or a reason says why a person is enough', () => {
  const readable = formIds.filter((id) => HAS_FILE || !MAPPED.includes(id));
  it.skipIf(!HAS_FILE)('the mapping is there', () => expect(parsed.ok).toBe(true));
  it.each(readable)('%s', (id) => {
    const reasons = READ_BY_PEOPLE[id] ?? {};
    const { definition } = newest(id);
    const open = unreadFields(definition, mappingOf(newest(id))).map(nameOf);
    // Payroll values stand in part (b), which asks the hand-over for them.
    const watched = (name: string) =>
      id === 'personalfragebogen' && questionOf(name) in PAYROLL_NEEDS;
    expect(open.filter((name) => !(name in reasons) && !watched(name))).toEqual([]);
    // No entry outlives its field, or covers an answer something reads by now.
    expect(Object.keys(reasons).filter((name) => !open.includes(name))).toEqual([]);
    expect(Object.values(reasons).filter((reason) => reason.trim().length < 15)).toEqual([]);
  });
});

// --- (b) ------------------------------------------------------------------------------------------

const INPUTS = { lohnartGehalt: '2000', kkBetriebsnummer: '12345678', kkNummer: '1' };

/** What the hand-over says to the person at the payroll program, the file itself left aside. */
function handOver(q: Questionnaire, form: RegisteredForm, mapping: ExportMapping) {
  const entries = { mandantennummer: '10001', mode: 'neu', inputs: INPUTS } as const;
  const result = buildLugImport(q, form.definition, mapping, entries);
  const { sheet, problems, notes, checks, blocking, employee } = result;
  const boxes = neededInputs(q, form.definition, mapping, INPUTS).map((needed) => needed.context);
  return {
    result,
    said: JSON.stringify([sheet, problems, notes, checks, blocking, employee, boxes]),
  };
}

/**
 * How many values the sheet shows as handed over although the file does not hold them and no line
 * under "Nicht übertragen" names their record. Only a count: no name of the program's fields.
 */
function onlyOnTheSheet({ text, sheet, problems }: LugImport): number {
  if (text === undefined) return 0;
  const lines = text.split('\r\n').map((line) => line.split(';'));
  const written = new Map<string, string[]>();
  for (const [number, mask, ...fields] of lines) {
    if (!/^1\d{3}$/.test(number ?? '') || fields.length === 0) continue;
    const values =
      lines
        .filter((line) => line[0] === number)
        .at(-1)
        ?.slice(1) ?? [];
    written.set(mask ?? '', [...(written.get(mask ?? '') ?? []), ...values]);
  }
  return sheet.filter(({ mask, value, problem }) => {
    if (value === '' || problem !== undefined) return false;
    const values = written.get(mask) ?? [];
    const at = values.indexOf(value);
    if (at >= 0) values.splice(at, 1);
    return at < 0 && !problems.some((line) => line.startsWith(mask));
  }).length;
}

/** Fields the mapping writes as a value; also theirs must show in every kind of employment. */
const writtenBy = (mapping: ExportMapping) =>
  new Set(
    [
      ...JSON.stringify(mapping.records).matchAll(
        /\{"field":"(\w+)"(?!,"(?:equals|in|contains|answered)")/g,
      ),
    ].map((match) => match[1] ?? ''),
  );

/** Answers that say there is nothing to hand over. */
const NOTHING = new Set(['false', 'nein', 'keine', 'keiner', 'keines']);

/** "field=answer" that may leave the hand-over as it is without one, each with its reason. */
const SAME_AS_EMPTY: Readonly<Record<string, string>> = {
  'rentenart=hinterbliebene': 'no pension of the person herself; a check hint asks for one',
  'rentenart=emTeil': 'a check hint names it, and the case carries the mark of a rare case',
  'rentenart=ausland': 'a pension from abroad carries the mark of a rare case',
  'rentenart=versorgungswerkAndere': 'carries the mark of a rare case',
  'krankenversicherung=privat': 'in a Minijob no contribution falls due then (§ 249b SGB V): 0',
  'krankenversicherung=anderweitig':
    'in a Minijob no contribution falls due then (§ 249b SGB V): 0',
  'agRvVerzichtEingang=2026-05-04': 'a waiver without a pension has its own case in part (c)',
  'agRvVerzichtEingang=2025-05-04': 'a waiver without a pension has its own case in part (c)',
  'agVertragsbeginn=2026-05-04': 'with Vorruhestandsgeld nobody takes up work; a rare case',
  'agVertragsbeginn=2025-05-04': 'with Vorruhestandsgeld nobody takes up work; a rare case',
};

interface GridCase {
  form: RegisteredForm;
  name: string;
  cast: Cast;
}
const COMMON: readonly CaseName[] = ['feste', 'minijob', 'werkstudent', 'altersrente'];
const [part = 1, parts = 1] = (process.env['NETZ_TEIL'] ?? '')
  .split('/')
  .filter(Boolean)
  .map(Number);
const GRID: GridCase[] = MAPPED.flatMap((id) =>
  (WIDE ? allForms.filter((form) => form.definition.id === id) : [newest(id)]).flatMap((form) => {
    const name = `${id} ${form.definition.version}`;
    if (id === 'sofortmeldung') return [{ form, name, cast: SOFORTMELDUNG }];
    const kinds = WIDE ? (Object.keys(CASES) as CaseName[]) : COMMON;
    return kinds.map((kind) => ({ form, name: `${name} ${kind}`, cast: CASES[kind]() }));
  }),
).filter((_, i) => i % parts === part - 1);

interface GridResult {
  /** Field → answer → the cases in which the hand-over is the same with it and without. */
  silent: Map<string, Record<string, string[]>>;
  tried: Set<string>;
  /** Questions none of whose samples the app takes: nothing is known of them. */
  untried: string[];
  onlyOnTheSheet: string[];
  cases: number;
}
let result: GridResult | undefined;

/** Every question of every case with each of its answers; played once for all tests of part (b). */
function grid(): GridResult {
  if (result !== undefined) return result;
  result = { silent: new Map(), tried: new Set(), untried: [], onlyOnTheSheet: [], cases: 0 };
  for (const { form, name, cast } of GRID) {
    const mapping = mappingOf(form);
    if (mapping === undefined) throw new Error(`no mapping for ${name}`);
    const written = writtenBy(mapping);
    const { questionnaire, refused } = fill(form, cast);
    if (refused.length > 0) throw new Error(`${name}: ${refused.join(', ')}`);
    const saidOf = (q: Questionnaire, what: string) => {
      const { said, result: file } = handOver(q, form, mapping);
      if (onlyOnTheSheet(file) > 0) result?.onlyOnTheSheet.push(`${name}: ${what}`);
      return said;
    };
    for (const { field, without, answers } of everyAnswer(form, questionnaire)) {
      const needed = PAYROLL_NEEDS[field.id];
      if (needed === undefined && !written.has(field.id)) continue;
      if (answers.length === 0) result.untried.push(`${name}: ${field.id}`);
      const speaking = answers.filter((answer) =>
        needed !== undefined && needed.length > 0
          ? needed.includes(answer.name)
          : !NOTHING.has(answer.name),
      );
      if (speaking.length === 0) continue;
      result.tried.add(field.id);
      const empty = saidOf(without, `without ${field.id}`);
      for (const answer of speaking) {
        result.cases += 1;
        if (saidOf(answer.questionnaire, `${field.id}=${answer.name}`) !== empty) continue;
        if (`${field.id}=${answer.name}` in SAME_AS_EMPTY) continue;
        const silent = result.silent.get(field.id) ?? {};
        (silent[answer.name] ??= []).push(name);
        result.silent.set(field.id, silent);
      }
    }
  }
  return result;
}
const LONG = { timeout: 600_000 };

describe.skipIf(!HAS_FILE)('(b) the hand-over writes an answer or names it', () => {
  // The first test plays the grid.
  it('plays every question', LONG, () => {
    expect(grid().cases).toBeGreaterThan(500 / parts);
    expect(grid().untried).toEqual([]);
  });
  it.each(Object.keys(PAYROLL_NEEDS))('%s', LONG, (field) => {
    expect(grid().silent.get(field) ?? {}).toEqual({});
    if (parts === 1) expect(grid().tried).toContain(field);
  });
  it('every other answer the mapping writes', LONG, () => {
    const others = [...grid().silent].filter(([field]) => !(field in PAYROLL_NEEDS));
    expect(Object.fromEntries(others)).toEqual({});
  });
  it('shows no value on the sheet that the file lacks', LONG, () => {
    expect(grid().onlyOnTheSheet.slice(0, 5)).toEqual([]);
  });
});

// --- (c) ------------------------------------------------------------------------------------------

interface Contradiction {
  name: string;
  /** Two answers of which at most one is true. */
  wrong: Cast;
  /** The same case without the contradiction: what is said there does not count as named. */
  right: Cast;
  /** The message must speak of it. */
  about: RegExp;
}

const told = new Map<string, string[]>();
/** The messages of a case, worked out once: many contradictions share the case without one. */
function messagesOf(form: RegisteredForm, cast: Cast): string[] {
  const key = `${form.definitionHash} ${JSON.stringify(cast)}`;
  const lines = told.get(key) ?? messages(form, fill(form, cast));
  told.set(key, lines);
  return lines;
}

/** What the app says only of the contradiction; the mark of a rare case is a message for those. */
function namedIn(form: RegisteredForm, { wrong, right, about }: Contradiction): boolean {
  const before = new Set(messagesOf(form, right));
  const said = messagesOf(form, wrong);
  return said.some(
    (line) =>
      line === RARE_CASE || (!before.has(line) && (line.startsWith('refused') || about.test(line))),
  );
}

/** A contradiction in the Personalfragebogen: the case with other answers, once untrue, once true. */
const pf = (
  name: string,
  kind: CaseName,
  about: RegExp,
  wrong: readonly [Answers, Answers],
  right: readonly [Answers, Answers] = [{}, {}],
): Contradiction => ({
  name,
  wrong: CASES[kind](...wrong),
  right: CASES[kind](...right),
  about,
});

/** What the person calls the employment → what the employer may call it without contradicting. */
const SAME_KIND: Readonly<Record<string, readonly string[]>> = {
  festeStelle: ['svpflichtig'],
  minijob: ['minijob'],
  aushilfe: ['kurzfristig'],
  ausbildung: ['ausbildung', 'dualesStudium'],
  praktikum: ['praktikum'],
  werkstudent: ['werkstudent'],
  freiwilligendienst: ['freiwilligendienst'],
  vorruhestand: ['vorruhestand'],
};
const KIND_OF: Readonly<Record<string, CaseName>> = {
  svpflichtig: 'feste',
  minijob: 'minijob',
  kurzfristig: 'aushilfe',
  ausbildung: 'ausbildung',
  dualesStudium: 'dualesStudium',
  praktikum: 'praktikum',
  werkstudent: 'werkstudent',
  freiwilligendienst: 'freiwilligendienst',
  vorruhestand: 'vorruhestand',
};
const kindsApart = Object.entries(SAME_KIND).flatMap(([person, same]) =>
  Object.entries(KIND_OF)
    .filter(([employer]) => !same.includes(employer))
    .map(([employer, kind]) =>
      pf(`"${person}" is "${employer}" to the employer`, kind, /Art der Beschäftigung/, [
        { artLautVereinbarung: person },
        {},
      ]),
    ),
);

const RETIRED = { bezugRente: true, rentenart: 'altersvoll', status: 'ruhestand' };
/** The employer has the paper; the person said there is nothing of the kind. */
const paper = (document: string, kind: CaseName, about: RegExp, answers: Answers = {}) =>
  pf(
    `the employer holds "${document}", the person's answers say otherwise`,
    kind,
    about,
    [answers, { agUnterlagen: [document] }],
    [answers, {}],
  );

const PERSONALFRAGEBOGEN: Contradiction[] = [
  // Requests and waivers on paper (§ 6 Abs. 1b, § 5 Abs. 4 S. 2 SGB VI)
  pf('exemption wanted, no request', 'minijob', /Befreiungsantrag/, [
    { rvBefreiungWunsch: 'ja' },
    {},
  ]),
  pf('request received, exemption not wanted', 'minijob', /Befreiungsantrag/, [
    {},
    { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-03-01' },
  ]),
  pf('request received, person never asked', 'feste', /Befreiungsantrag/, [
    {},
    { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-03-01' },
  ]),
  pf('already exempt, but no other Minijob', 'minijob', /Befreiung/, [
    { rvBefreiungWunsch: 'schonBefreit' },
    {},
  ]),
  pf('waiver wanted, none signed', 'altersrente', /Verzicht/, [{ rvVerzicht: 'ja' }, {}]),
  pf('waiver signed, not wanted', 'altersrente', /Verzicht/, [
    { rvVerzicht: 'nein' },
    { agUnterlagen: ['rvVerzicht'], agRvVerzichtEingang: '2026-03-01' },
  ]),
  pf('waiver signed, nothing to waive', 'feste', /Verzicht/, [
    {},
    { agUnterlagen: ['rvVerzicht'], agRvVerzichtEingang: '2026-03-01' },
  ]),
  // Papers the employer holds against what the person says; each would change a key
  paper('rentenbescheid', 'feste', /Rente/),
  paper('pensionsbescheid', 'feste', /Pension/),
  paper('versorgungswerkBefreiung', 'feste', /Versorgungswerk|Befreiungsbescheid/),
  paper('kvBefreiungsbescheid', 'ueberJaegPrivat', /Befreiungsbescheid|Befreiung/),
  paper('immatrikulation', 'feste', /Studi|Immatrikulation/),
  paper('schulbescheinigung', 'feste', /Schul|Schüler/),
  paper('schwerbehindertenausweis', 'feste', /behinder/i),
  paper('kinderNachweise', 'feste', /Kind/),
  paper('pkvBescheinigung', 'feste', /privat/i),
  paper('praktikumOrdnung', 'praktikum', /vorgeschrieben|Pflicht/),
  paper('bav', 'feste', /Altersversorgung/),
  paper('vwlVertrag', 'feste', /vermögenswirksam/i),
  paper('sozialkasse', 'feste', /Sozialkasse/),
  // Status against the job
  pf('pupil in full time', 'feste', /Schul|Schüler/, [
    { geburtsdatum: '2008-05-17', status: 'schueler', schulart: 'allgemein' },
    { agArbeitszeitform: 'vollzeit', agWochenstunden: '40.00' },
  ]),
  pf('pupil in a training', 'ausbildung', /Schul|Schüler/, [
    { status: 'schueler', schulart: 'allgemein' },
    {},
  ]),
  pf(
    'school ends after the first day',
    'feste',
    /Schul/,
    [
      {
        geburtsdatum: '2007-05-17',
        status: 'schulende',
        schulendeDatum: '2026-07-31',
        planNachSchule: 'arbeit',
      },
      {},
    ],
    [
      {
        geburtsdatum: '2007-05-17',
        status: 'schulende',
        schulendeDatum: '2025-07-31',
        planNachSchule: 'arbeit',
      },
      {},
    ],
  ),
  pf('Werkstudent without studies', 'werkstudent', /Studium|Werkstudent/, [
    { status: 'arbeitnehmer' },
    {},
  ]),
  pf('prescribed during studies, without studies', 'pflichtpraktikum', /Studi/, [
    { status: 'arbeitnehmer' },
    {},
  ]),
  pf(
    'retired without a pension',
    'feste',
    /Rente|Ruhestand/i,
    [{ geburtsdatum: '1958-01-02', status: 'ruhestand' }, {}],
    [{ geburtsdatum: '1958-01-02' }, {}],
  ),
  pf('in training elsewhere, no other job', 'feste', /Ausbildung/, [
    { geburtsdatum: '2005-05-17', status: 'ausbildungAnderswo' },
    {},
  ]),
  pf('civil servant, no other job', 'feste', /Beamt/, [
    { status: 'beamter', beamtBeihilfe: true, krankenversicherung: 'privat' },
    {},
  ]),
  pf('parental leave elsewhere, no other job', 'feste', /Elternzeit/, [
    { elternzeitAnderswo: true, elternzeitBis: '2026-12-31', elternzeitZustimmung: 'ja' },
    {},
  ]),
  pf(
    'unemployed next to a main job',
    'feste',
    /Arbeitslos|arbeitslos/,
    [
      {
        status: 'arbeitslos',
        leistungArbeitslos: 'arbeitslosengeld',
        arbeitsuchendSeit: '2026-01-01',
        ...nextTo(),
      },
      {},
    ],
    [nextTo(), {}],
  ),
  pf('Arbeitslosengeld with 40 hours a week', 'feste', /Arbeitslos/, [
    {
      status: 'arbeitslos',
      leistungArbeitslos: 'arbeitslosengeld',
      arbeitsuchendSeit: '2026-01-01',
    },
    { agArbeitszeitform: 'vollzeit', agWochenstunden: '40.00' },
  ]),
  // Insurance
  pf('private insurance, employer names a voluntary member', 'ueberJaegPrivat', /Selbstzahler/, [
    {},
    { agFirmenzahler: 'firmenzahler' },
  ]),
  pf(
    'statutory insurance above the JAEG, employer says not voluntary',
    'ueberJaegPrivat',
    /freiwillig/i,
    [{ krankenversicherung: 'gesetzlich' }, {}],
  ),
  pf('private insurance far below the JAEG without a reason', 'feste', /privat/i, [
    { krankenversicherung: 'privat' },
    {},
  ]),
  pf('above the JAEG only by the employer', 'feste', /Jahresarbeitsentgeltgrenze/, [
    {},
    { agUeberJaeg: true, agFirmenzahler: 'firmenzahler' },
  ]),
  pf('above the JAEG only by the pay', 'feste', /Jahresarbeitsentgeltgrenze/, [
    {},
    { agMonatsentgelt: '7500.00' },
  ]),
  // Whoever has a Kinderfreibetrag (§ 32 Abs. 6 EStG) or Steuerklasse II (§ 24b EStG) has or had a
  // child, so "no children", and with it the surcharge of § 55 Abs. 3 SGB XI, cannot be right.
  pf('no children, but Kinderfreibeträge', 'feste', /Kinder/, [
    { kinderfreibetraege: '2', kinder: false },
    {},
  ]),
  pf('no children, but Steuerklasse II', 'feste', /Kind|Steuerklasse/, [
    { steuerklasse: '2', kinder: false },
    {},
  ]),
  pf('Steuerklasse VI without any other employer', 'feste', /Dienstverhältnis|Steuerklasse/, [
    { dienstverhaeltnis: 'weiteres' },
    {},
  ]),
  // Dates that contradict the first day or a birth date (§§ 236, 236a SGB VI: nobody draws a full
  // old-age pension before 60)
  pf(
    'old-age pension at 35',
    'feste',
    /alt|Alters.*Geburtsdatum|Geburtsdatum/,
    [{ ...RETIRED, renteSeit: '2020-01-01' }, {}],
    [{ geburtsdatum: '1960-01-17', ...RETIRED, renteSeit: '2024-01-01' }, {}],
  ),
  pf('pension from before the birth', 'altersrente', /Geburtsdatum/, [
    { renteSeit: '1950-01-01' },
    {},
  ]),
  pf('pension begins after the first day', 'altersrente', /Rente beginnt/, [
    { renteSeit: '2026-08-01' },
    {},
  ]),
  pf('Pension begins after the first day', 'feste', /Pension beginnt/, [
    {
      geburtsdatum: '1960-05-17',
      status: 'ruhestand',
      bezugPension: true,
      pensionArt: 'alter',
      pensionSeit: '2026-08-01',
    },
    {},
  ]),
  pf('studies end before the first day', 'werkstudent', /Studienabschluss/, [
    { studienendeErwartet: '2026-01' },
    {},
  ]),
  pf(
    'parental leave ends before the first day',
    'feste',
    /Elternzeit/,
    [{ elternzeitAnderswo: true, elternzeitBis: '2025-12-31', ...nextTo() }, {}],
    [nextTo(), {}],
  ),
  pf('service ends before the first day', 'feste', /Wehrdienst/, [
    { status: 'dienst', dienstBis: '2025-12-31' },
    {},
  ]),
  pf('pension for incapacity ends before the first day', 'feste', /Erwerbsminderung/, [
    {
      bezugRente: true,
      rentenart: 'emVoll',
      renteSeit: '2020-01-01',
      emBefristetBis: '2025-12-31',
    },
    {},
  ]),
  pf(
    'unemployed only after the first day',
    'feste',
    /arbeitslos|arbeitsuchend/,
    [{ status: 'arbeitslos', leistungArbeitslos: 'keine', arbeitsuchendSeit: '2026-08-01' }, {}],
    [{ status: 'arbeitslos', leistungArbeitslos: 'keine', arbeitsuchendSeit: '2026-01-01' }, {}],
  ),
  pf(
    'proof of the disability ended before the first day',
    'feste',
    /behinder|gültig/i,
    [
      {},
      {
        agSchwerbehinderung: 'schwerbehindert',
        agGdb: '60',
        agSbGueltigAb: '2020-01-01',
        agSbGueltigBis: '2025-12-31',
      },
    ],
    [{}, { agSchwerbehinderung: 'schwerbehindert', agGdb: '60', agSbGueltigAb: '2020-01-01' }],
  ),
  // Two answers of the employer
  pf('severely disabled with a degree of 30', 'feste', /Grad der Behinderung/, [
    {},
    { agSchwerbehinderung: 'schwerbehindert', agGdb: '30' },
  ]),
  pf('gleichgestellt with a degree of 60', 'feste', /Grad der Behinderung/, [
    {},
    { agSchwerbehinderung: 'gleichgestellt', agGdb: '60' },
  ]),
  pf('full time with 10 hours a week', 'feste', /Vollzeit|Stunden/, [
    {},
    { agArbeitszeitform: 'vollzeit', agWochenstunden: '10.00' },
  ]),
  pf('part time with 40 hours a week', 'feste', /Teilzeit|Stunden/, [
    {},
    { agArbeitszeitform: 'teilzeit', agWochenstunden: '40.00' },
  ]),
  pf('Minijob with 40 hours a week', 'minijob', /Wochenstunden/, [
    {},
    { agWochenstunden: '40.00' },
  ]),
  pf('Aushilfe whose contract runs on', 'aushilfe', /befristet/, [
    {},
    { agBefristetBis: '2026-10-15' },
  ]),
  pf('Aushilfe without a fixed term', 'aushilfe', /befristet|keine kurzfristige/i, [
    {},
    { agBefristet: false },
  ]),
  pf('Aushilfe with more working days than days', 'aushilfe', /Arbeitstag/, [
    {},
    { agKurzfristigArbeitstage: '200' },
  ]),
  pf('internship whose contract runs on', 'praktikum', /befristet/, [
    {},
    { agBefristet: true, agBefristetBis: '2027-12-31' },
  ]),
  pf('training whose contract ends two years before it', 'ausbildung', /befristet|Ende/, [
    {},
    { agBefristet: true, agBefristetBis: '2027-02-28' },
  ]),
  pf('Ausbildungsvergütung without a training', 'feste', /Ausbildungsvergütung/, [
    {},
    {
      agEntgeltArt: 'ausbildungsverguetung',
      agAusbildungsverguetung: [{ rowId: 'r1', avJahr: '1', avBetrag: '1000.00' }],
    },
  ]),
  pf('birth date against the insurance number', 'feste', /Versicherungsnummer/, [
    { versicherungsnummer: '65170591M521' },
    {},
  ]),
  pf(
    'Regelaltersgrenze denied, but reached by the birth date',
    'feste',
    /Regelaltersgrenze/,
    [
      { geburtsdatum: '1960-01-17', ragErreicht: 'nein' },
      { agBeschaeftigungsbeginn: '2026-08-01' },
    ],
    [{ geburtsdatum: '1960-01-17', ragErreicht: 'ja' }, { agBeschaeftigungsbeginn: '2026-08-01' }],
  ),
  // A contradiction with the other jobs
  pf('exempt in the other Minijob, not here', 'minijob', /Befreiung/, [
    {
      rvBefreiungWunsch: 'nein',
      ...nextTo({
        jobArt: 'minijob',
        jobEntgeltMonat: '100.00',
        jobStundenWoche: '2.00',
        jobRvBefreit: 'ja',
      }),
    },
    {},
  ]),
  pf('says exempt elsewhere, the other Minijob is not', 'minijob', /Befreiung/, [
    {
      rvBefreiungWunsch: 'schonBefreit',
      ...nextTo({
        jobArt: 'minijob',
        jobEntgeltMonat: '100.00',
        jobStundenWoche: '2.00',
        jobRvBefreit: 'nein',
      }),
    },
    {},
  ]),
  pf(
    'Aktivrente in Steuerklasse VI without the confirmation',
    'altersrente',
    /Aktivrente/,
    [{ dienstverhaeltnis: 'weiteres', aktivrenteNichtAnderswo: false }, {}],
    [{ dienstverhaeltnis: 'weiteres', aktivrenteNichtAnderswo: true }, {}],
  ),
];

const change = (cast: Cast, role: string, answers: Answers): Cast => ({
  ...cast,
  [role]: { ...cast[role], ...answers },
});
const other =
  (cast: Cast, role: string) =>
  (name: string, about: RegExp, wrong: Answers, right: Answers = {}): Contradiction => ({
    name,
    wrong: change(cast, role, wrong),
    right: change(cast, role, right),
    about,
  });
const car = other(DIENSTWAGEN, 'arbeitgeber');
const leaving = other({ arbeitgeber: AUSTRITT }, 'arbeitgeber');
const voucher = other({ aussteller: EIGENBELEG }, 'aussteller');

const OTHER_FORMS: Readonly<Record<string, Contradiction[]>> = {
  dienstwagen: [
    ...[
      'fahrtenbuch',
      'einzelbewertung',
      'zuzahlung',
      'heimfahrten',
      'fahrer',
      'mehrereNutzer',
      'ladestrom',
      'gehaltsumwandlung',
    ].map((option) => car(`special case ${option}`, /Sonderfall/, { agSonderfaelle: [option] })),
    // § 6 Abs. 1 Nr. 4 S. 3, § 8 Abs. 2 S. 4 EStG: the Fahrtenbuch replaces the 1 %
    car('Fahrtenbuch against the proposed rate', /Ansatz.*Fahrtenbuch|Fahrtenbuch.*prüfen/i, {
      agSonderfaelle: ['fahrtenbuch'],
    }),
    car('no erste Tätigkeitsstätte, but drives to it', /erste Tätigkeitsstätte/, {
      agErsteTaetigkeitsstaette: 'keine',
    }),
    car('handed over before it was registered', /Erstzulassung|zugelassen/, {
      agErstzulassung: '2026-05-02',
    }),
    car(
      'first private use by anyone after this hand-over',
      /Überlass|überlass/,
      { agAntrieb: 'elektro', agAnschaffung: '2024-05-02', agErstUeberlassungPrivat: '2026-09-01' },
      { agAntrieb: 'elektro', agAnschaffung: '2024-05-02', agErstUeberlassungPrivat: '2026-03-01' },
    ),
    {
      ...car('drives allowed, no distance', /Entfernung/, {}),
      wrong: change(DIENSTWAGEN, 'person', { entfernungKm: undefined }),
    },
  ],
  austritt: [
    leaving('letter dated after its receipt', /datiert|Zugang/, {
      agKuendigungDatum: '2026-04-20',
    }),
    leaving('received after the end', /zugegangen|Zugang/, {
      agKuendigungDatum: '2026-07-01',
      agKuendigungZugang: '2026-07-02',
    }),
    leaving('fristlos, but ends three months later', /fristlos/i, { agKuendigungArt: 'fristlos' }),
    leaving('Abfindung by § 1a KSchG, never offered', /§ 1a KSchG|Abfindung/, {
      agAbfindungsangebot1a: false,
    }),
    leaving('in the firm since after the end', /Betrieb seit|Betriebszugehörigkeit/, {
      agBetriebszugehoerigkeitSeit: '2026-08-01',
    }),
    leaving(
      'pay beyond the end, until before it',
      /Arbeitsentgelt/,
      { agEntgeltUeberEnde: 'ja', agEntgeltUeberEndeBis: '2026-05-31' },
      { agEntgeltUeberEnde: 'ja', agEntgeltUeberEndeBis: '2026-07-31' },
    ),
    leaving(
      'released from work after the end',
      /Freistellung/,
      { agFreistellung: 'unwiderruflichEinseitig', agFreistellungAb: '2026-08-01' },
      { agFreistellung: 'unwiderruflichEinseitig', agFreistellungAb: '2026-06-01' },
    ),
  ],
  eigenbeleg: [
    voucher('issued before it happened', /Datum/, { ausstellungsdatum: '2026-02-01' }),
    voucher(
      'a company cannot draw privately',
      /Kapitalgesellschaft/,
      { vorgangsart: 'privatentnahme', rechtsform: 'kapitalgesellschaft' },
      { vorgangsart: 'privatentnahme', rechtsform: 'einzelunternehmen' },
    ),
    voucher('paid in cash, not in the cash book', /Kassenbuch/, { kassenbuch: false }),
    voucher(
      'a gift above the limit',
      /Freigrenze/,
      { artAusgabe: 'geschenk', betrag: '80.00' },
      {},
    ),
  ],
};

/** Two values of a field that say different things; the first two options of a choice. */
const TWO: Readonly<Record<string, readonly [unknown, unknown]>> = {
  postleitzahlDe: ['12345', '54321'],
  bic: ['COBADEFFXXX', 'DEUTDEFF'],
  // The three characters in the middle are free and not part of the check digits.
  glaeubigerId: ['DE98ZZZ09999999999', 'DE98AAA09999999999'],
};
function valuesApart(field: FieldDefinition): (readonly [unknown, unknown])[] {
  switch (field.type) {
    case 'iban':
      return [['DE89370400440532013000', 'DE02120300000000202051']];
    case 'boolean':
      return [[true, false]];
    case 'date':
      return [['2026-01-05', '2026-01-06']];
    case 'text':
      return [TWO[field.textFormat ?? ''] ?? ['Muster', 'Beispiel']];
    case 'choice': {
      const given = optionsOf(field).map((option) => option.id);
      const pairs = given
        .slice(0, 12)
        .flatMap((a, i) => given.slice(i + 1, 12).map((b) => [a, b] as const));
      return WIDE ? pairs : pairs.slice(0, 1);
    }
    case 'multiChoice':
      return [optionsOf(field).map((option) => [option.id])].map(([a, b]) => [a, b] as const);
    default:
      return [];
  }
}

/**
 * An answer proposed or given by another role (fromRole) and answered differently by the person who
 * was first and never saw it. Answers one role has of its own ("Weiß ich nicht.") contradict nothing.
 */
function takenApart({ definition }: RegisteredForm): Contradiction[] {
  const known = fieldsById(definition);
  return [...known.values()].flatMap((field) => {
    const { fromRole } = field;
    const source = known.get(fromRole?.field ?? '');
    if (fromRole === undefined || source === undefined || fromRole.onlyTaken === true) return [];
    const cast = (here: unknown, there: unknown): Cast => ({
      [field.role]: { ...opening(definition, field), [field.id]: here },
      [source.role]: { ...opening(definition, source), [source.id]: there },
    });
    const own = new Set(optionsOf(source).map((option) => option.id));
    return valuesApart(source).flatMap(([a, b]) => {
      const here = takenOverValue(fromRole, a as FieldValue);
      const same = takenOverValue(fromRole, b as FieldValue);
      const foreign = fromRole.map === undefined && typeof here === 'string' && own.size > 0;
      if (here === same || (foreign && !optionsOf(field).some((option) => option.id === here)))
        return [];
      return [
        {
          name: `${definition.version}: ${field.id} "${String(here)}", ${source.role} says "${String(b)}"`,
          wrong: cast(here, b),
          right: cast(here, a),
          about: new RegExp(`„${field.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}“`),
        },
      ];
    });
  });
}

/** Answers that make up the contradiction and were never asked: such a pair would prove nothing. */
function notPlayed(form: RegisteredForm, { wrong, right }: Contradiction): string[] {
  const changed = Object.fromEntries(
    Object.entries(wrong).map(([role, answers]) => [
      role,
      Object.fromEntries(
        Object.entries(answers).filter(
          ([id, value]) => JSON.stringify(value) !== JSON.stringify(right[role]?.[id]),
        ),
      ),
    ]),
  );
  return notAsked(fill(form, wrong), changed);
}

const versionsOf = (id: string) =>
  WIDE ? allForms.filter((form) => form.definition.id === id) : [newest(id)];

/** Fields that change nothing on their own in any case tried, each with what it acts together with. */
const TOGETHER: Readonly<Record<string, string>> = {
  agZyklusWochen: 'the three numbers of the shift cycle give the weekly hours only together',
  agArbeitstageZyklus: 'the three numbers of the shift cycle give the weekly hours only together',
  agStundenZyklus: 'the three numbers of the shift cycle give the weekly hours only together',
  agRandzeiten: 'counts only in a job fixed to at most 26 weeks',
  agJahresstunden: 'decides only where the weekly hours count (a student, an unemployed person)',
  agAtzVorherStunden: 'decides only in the Blockmodell, by whether it was full time',
  agKurzfristigArbeitstage:
    'the days of an Aushilfe within three months decide nothing (GfR B 2.3.1)',
  agKurzfristigBis:
    'the end of the contract stands in for it; a later one has its case in part (c)',
  agVorruhestandBetrag: 'stands on the document; a rare case, whose pay is named as not written',
  pkvBestand2026: 'counts only for a start in 2027 (§ 6 Abs. 8 SGB V)',
  gewaehlteKrankenkasse: 'read together with the kind of insurance; voluntary, no key hangs on it',
  vorbeschaeftigungen: 'one short earlier job reaches no limit; the rows are added up',
  ueber20hZeiten: 'one short time reaches no limit; the rows are added up',
  // Said by part (b): the hand-over does not name them.
  agBavVertraege: 'part (b) asks the hand-over for it',
};

// A rule that names a field may still never fire; read is not enough.
describe.skipIf(!WIDE || !HAS_FILE)('(a) an answer a rule reads does something somewhere', () => {
  it('personalfragebogen', { timeout: 600_000 }, () => {
    const form = newest('personalfragebogen');
    const mapping = mappingOf(form);
    if (mapping === undefined) throw new Error('no mapping');
    const state = (questionnaire: Questionnaire) =>
      JSON.stringify([
        messages(form, { questionnaire, refused: [] }),
        derive(questionnaire, form.definition).map(proposalLine),
        form.definition.roles.map(({ id }) => [...visibleIn(form, questionnaire, id)]),
        handOver(questionnaire, form, mapping).said,
      ]);
    const asked = new Set<string>();
    const acts = new Set<string>();
    for (const cast of Object.values(CASES)) {
      const { questionnaire } = fill(form, cast());
      for (const { field, without, answers } of everyAnswer(form, questionnaire)) {
        asked.add(field.id);
        if (acts.has(field.id) || answers.length === 0) continue;
        const empty = state(without);
        if (answers.some((answer) => state(answer.questionnaire) !== empty)) acts.add(field.id);
      }
    }
    const unread = new Set(unreadFields(form.definition, mapping).map((field) => field.id));
    const silent = [...asked].filter((id) => !acts.has(id) && !unread.has(id));
    expect(silent.filter((id) => !(id in TOGETHER))).toEqual([]);
  });
});

describe('(c) two answers that cannot both be true are reported', () => {
  describe('answers one role takes over from another', () => {
    it.each(
      formIds.flatMap(versionsOf).flatMap((form) =>
        takenApart(form).map((pair) => ({
          form,
          pair,
          name: `${form.definition.id} ${pair.name}`,
        })),
      ),
    )('$name', ({ form, pair }) => {
      expect(namedIn(form, pair)).toBe(true);
    });
  });
  // Older versions are frozen; what they miss, the draft has to have.
  describe.each(
    Object.entries({ personalfragebogen: [...kindsApart, ...PERSONALFRAGEBOGEN], ...OTHER_FORMS }),
  )('%s', (id, pairs) => {
    it.each(pairs)('$name', (pair) => {
      expect(notPlayed(newest(id), pair)).toEqual([]);
      expect(namedIn(newest(id), pair)).toBe(true);
    });
  });
});
