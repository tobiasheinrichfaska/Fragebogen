// Safety net: no answer goes under. What a person or an employer answers is read by a rule, a hint, an
// exclusion or the payroll mapping, or a reason says why a person reading the document is enough (a);
// the hand-over to the payroll program writes it or names it as not written (b); two answers that
// cannot both be true are reported (c). What is expected comes from the law and from what the app
// promises, never from what it returns: a red test is a defect to fix, not a value to adapt.
//
// NETZ=weit runs every mapped version in every kind of employment, an opened question once for every
// answer that opens it, every pair of options one role takes over from another, and whether a rule that
// reads an answer ever acts on it. NETZ_TEIL=2/20 plays a twentieth of the grid of the hand-over, about
// a minute; the first part runs all the rest too, about five.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { derive, proposalLine, RARE_CASE } from '../../src/logic/derivations';
import {
  mappingFor,
  parseExportMappings,
  subFields,
  type ExportMapping,
} from '../../src/logic/exportMapping';
import { displayValue } from '../../src/logic/display';
import { fieldsById, takenOverValue } from '../../src/logic/form';
import { compareVersions, type RegisteredForm } from '../../src/logic/formRegistry';
import {
  buildLugImport,
  neededInputs,
  NOT_WRITTEN,
  type LugImport,
} from '../../src/logic/lugImport';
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
  changedLater,
  constantsOf,
  everyAnswer,
  fieldsNamed,
  fill,
  gateFields,
  messages,
  notAsked,
  opening,
  unreadFields,
  visibleIn,
  type Cast,
} from '../support/nichtsGehtUnter';
import { CASES, SOFORTMELDUNG, type CaseName } from '../support/nichtsGehtUnterFaelle';
import {
  CONSTANTS,
  GATES,
  MISSING_PAPER,
  NEVER_ASKED,
  NOT_HANDED_OVER,
  PAYROLL_NEEDS,
  PREVIOUS_SILENT,
  PREVIOUS_UNREAD,
  READ_BY_PEOPLE,
} from '../support/nichtsGehtUnterListen';
import {
  kindsApart,
  OTHER_FORMS,
  PERSONALFRAGEBOGEN,
  type Contradiction,
} from '../support/nichtsGehtUnterWidersprueche';

const WIDE = process.env['NETZ'] === 'weit';
const [part = 1, parts = 1] = (process.env['NETZ_TEIL'] ?? '')
  .split('/')
  .filter(Boolean)
  .map(Number);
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
/** The published version before the newest state: the last people used, still in use for a while. */
const previous = (id: string): RegisteredForm | undefined => {
  const { version } = newest(id).definition;
  return allForms
    .filter(({ definition }) => definition.id === id && definition.version !== version)
    .sort((a, b) => compareVersions(b.definition.version, a.definition.version))[0];
};
const versionName = ({ definition }: RegisteredForm) => `${definition.id} ${definition.version}`;

/** "field" or "field[a,b]"; a column as "table.column". */
const nameOf = ({ id, options }: { id: string; options: string[] }) =>
  options.length === 0 ? id : `${id}[${options.join(',')}]`;
/** The question an unread answer belongs to: the table of a column. */
const questionOf = (name: string) => name.split(/[.[]/)[0] ?? name;

// The newest state of each form: its draft, else its newest published version. A published version is
// frozen, so what the version after it reads (or no longer asks) is not reported again.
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
  // An answer only the conditions of other questions read is easily lost: each needs a reason too.
  it.each(readable)('%s: fields that only open other questions', (id) => {
    const form = newest(id);
    expect(gateFields(form.definition, mappingOf(form)).sort()).toEqual(
      Object.keys(GATES[id] ?? {}).sort(),
    );
  });
  // Frozen versions, still in use: what only the version after them reads is said here.
  it.each(readable.filter((id) => previous(id) !== undefined))(
    '%s: what the version before leaves unread',
    (id) => {
      const form = previous(id) ?? newest(id);
      const names = ({ definition }: RegisteredForm, mapping = mappingOf(form)) =>
        unreadFields(definition, mapping).map(nameOf);
      const later = new Set(names(newest(id), mappingOf(newest(id))));
      const only = names(form).filter(
        (name) =>
          !later.has(name) && !(id === 'personalfragebogen' && questionOf(name) in PAYROLL_NEEDS),
      );
      expect(only).toEqual(PREVIOUS_UNREAD[versionName(form)] ?? []);
    },
  );
});

// --- (b) ------------------------------------------------------------------------------------------

const INPUTS = { lohnartGehalt: '2000', kkBetriebsnummer: '12345678', kkNummer: '1' };

interface Said {
  result: LugImport;
  /** Every line of the hand-over, one of the sheet starting with its mask and field. */
  lines: string[];
}
const rowKey = (mask: string, field: string) => `${mask}|${field}|`;

/** What the hand-over says to the person at the payroll program, the file itself left aside. */
function handOver(q: Questionnaire, form: RegisteredForm, mapping: ExportMapping): Said {
  const entries = { mandantennummer: '10001', mode: 'neu', inputs: INPUTS } as const;
  const result = buildLugImport(q, form.definition, mapping, entries);
  const boxes = neededInputs(q, form.definition, mapping, INPUTS);
  return {
    result,
    lines: [
      ...result.sheet.map(({ mask, field, value, problem = '', note = '' }) =>
        [rowKey(mask, field), value, problem, note].join('|'),
      ),
      ...result.problems,
      ...result.notes,
      ...result.checks,
      ...result.blocking,
      // Name and first working day stand in the head of the file, not on the sheet.
      ...(result.text ?? '').split('\r\n'),
      ...boxes.flatMap(({ context }) => context.map(({ label, value }) => `${label}: ${value}`)),
    ],
  };
}

const baseName = (name: string) => name.split('(')[0]?.trim() ?? '';

/** The answers a piece of the mapping reads; for a proposal every answer its rules read. */
function answersRead(definition: RegisteredForm['definition']): (piece: unknown) => string[] {
  const proposals = new Map(
    (definition.derivations ?? []).map((rule) => [rule.id, fieldsNamed(rule)]),
  );
  return (piece) => [
    ...fieldsNamed(piece),
    ...[...(JSON.stringify(piece) ?? '').matchAll(/"derivation":"(\w+)"/g)].flatMap(
      ([, rule = '']) => [...(proposals.get(rule) ?? [])],
    ),
  ];
}

/** Per field of the form: the rows of the sheet its answer can stand in, or decides about. */
function rowsOf(
  definition: RegisteredForm['definition'],
  mapping: ExportMapping,
): ReadonlyMap<string, readonly string[]> {
  const rows = new Map<string, string[]>();
  const read = answersRead(definition);
  for (const { mask, when, fits, fields } of mapping.records) {
    for (const field of fields) {
      for (const id of new Set(read([when ?? null, fits ?? null, field.values]))) {
        rows.set(id, [...(rows.get(id) ?? []), rowKey(mask, field.label ?? baseName(field.name))]);
      }
    }
  }
  return rows;
}

/**
 * Per row of the sheet: the roles whose answers its value stands for. The value itself says so, or the
 * condition of its record where the value is a constant or the Kanzlei's own; a companion (the month a
 * value holds from) counts for nobody else. Asked of the whole target field, a value of the other role
 * hid behind its neighbours (audit 2026-12-26).
 */
function rolesPerValue(
  definition: RegisteredForm['definition'],
  mapping: ExportMapping,
): ReadonlyMap<string, ReadonlySet<string | undefined>> {
  const owner = new Map([...fieldsById(definition).values()].map((f) => [f.id, f.role] as const));
  const read = answersRead(definition);
  const rolesOf = (piece: unknown) => read(piece).map((id) => owner.get(id));
  const roles = new Map<string, Set<string | undefined>>();
  for (const { mask, when, fits, fields } of mapping.records) {
    for (const { name, label = baseName(name), values } of fields) {
      const subs = subFields(name);
      values.forEach((value, i) => {
        const core = values.filter((one) => one.companion !== true);
        // A companion stands beside the values it belongs to.
        const own = rolesOf(value.companion === true ? [value, ...core] : value);
        const key = rowKey(mask, subs.length > 1 ? `${label} › ${subs[i] ?? ''}` : label);
        const known = roles.get(key) ?? new Set();
        for (const role of own.length > 0 ? own : rolesOf([when ?? null, fits ?? null])) {
          known.add(role);
        }
        roles.set(key, known);
      });
    }
  }
  return roles;
}

/** The lines only `now` has, each as often as it is new. */
function added(before: readonly string[], now: readonly string[]): string[] {
  const left = [...before];
  return now.filter((line) => {
    const at = left.indexOf(line);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

/**
 * Whether one of the new lines carries this answer: a row of the sheet it belongs in, or a line that
 * names the question or what was answered. Another line that merely changed with it is not enough.
 */
function carries(
  lines: readonly string[],
  field: FieldDefinition,
  value: unknown,
  rows: readonly string[],
): boolean {
  const shown = displayValue(field, value as FieldValue);
  return lines.some(
    (line) =>
      rows.some((row) => line.startsWith(row.slice(0, -1))) ||
      line.includes(field.label) ||
      (shown.length > 2 && line.includes(shown)),
  );
}

/**
 * Values the sheet shows as handed over although the file does not hold them at their place and nothing
 * marks them as left out. Only a count: no name of the program's fields.
 */
function onlyOnTheSheet({ text, sheet }: LugImport): number {
  if (text === undefined) return 0;
  const lines = text.split('\r\n').map((line) => line.split(';'));
  // The values of the file per mask, in the order of its records and fields — that of the sheet.
  const written = new Map<string, string[]>();
  for (const [number, mask = '', ...fields] of lines) {
    if (!/^1\d{3}$/.test(number ?? '') || fields.length === 0) continue;
    const values =
      lines
        .filter((line) => line[0] === number)
        .at(-1)
        ?.slice(1) ?? [];
    written.set(mask, [...(written.get(mask) ?? []), ...values]);
  }
  const reached = new Map<string, number>();
  return sheet.filter(({ mask, value, problem, note }) => {
    if (value === '' || problem !== undefined || note?.endsWith(NOT_WRITTEN)) return false;
    const at = (written.get(mask) ?? []).indexOf(value, reached.get(mask) ?? 0);
    if (at >= 0) reached.set(mask, at + 1);
    return at < 0;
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

/** Lists whose options have a condition: the app compares a ticked one with it (hint notOffered:…). */
const withConditionalOptions = (fields: readonly FieldDefinition[]) =>
  fields.filter((field) => field.options?.some((option) => option.showIf)).map(({ id }) => id);

/** Answers that say there is nothing to hand over. */
const NOTHING = new Set(['false', 'nein', 'keine', 'keiner', 'keines']);

/** Answers that leave the hand-over as it is without one, each with its reason and the cases it holds in. */
const SAME_AS_EMPTY: readonly {
  field: string;
  answers?: readonly string[];
  kinds?: readonly CaseName[];
  /** Only where one of these answers opened the question. */
  by?: readonly string[];
  reason: string;
}[] = [
  {
    field: 'rentenart',
    answers: ['emTeil', 'ausland', 'hinterbliebene', 'versorgungswerkAndere'],
    reason:
      'decides only the keys, which are written; this kind leaves them, and a rare one is marked',
  },
  {
    field: 'agRvVerzichtEingang',
    kinds: (Object.keys(CASES) as CaseName[]).filter((kind) => kind !== 'altersrente'),
    reason:
      'ticked for a person with nothing to waive, which the hint notOffered:agUnterlagen says',
  },
  ...['versorgungswerkName', 'versorgungswerkNummer'].map((field) => ({
    field,
    by: ['versorgungswerk=offen', 'versorgungswerk=beantragt'],
    reason: 'handed over only with an exemption; until then hints ask the Kanzlei for the notice',
  })),
  {
    field: 'agVertragsbeginn',
    kinds: ['vorruhestand'],
    reason: 'with Vorruhestandsgeld nobody takes up work, so no contract start is handed over',
  },
  {
    field: 'aktivrenteMonat',
    kinds: ['haushalt'],
    reason: 'an Aushilfe has no Aktivrente (§ 3 Nr. 21 EStG), so the month is of no matter to it',
  },
  {
    field: 'krankenversicherung',
    answers: ['privat', 'anderweitig'],
    kinds: ['minijob'],
    reason: 'the Minijob then has the KV key 0, which is written with and without the answer',
  },
];

interface GridCase {
  form: RegisteredForm;
  kind: string;
  name: string;
  cast: Cast;
}
/** The kinds of employment of a default run: the newest version in the common ones, the one before in two. */
const COMMON: readonly CaseName[] = [
  'feste',
  'ueberJaegPrivat',
  'minijob',
  'aushilfe',
  'ausbildung',
  'werkstudent',
  'altersrente',
];
const COMMON_PREVIOUS: readonly CaseName[] = ['feste', 'minijob'];
const gridCases = (form: RegisteredForm, kinds: readonly CaseName[]): GridCase[] =>
  form.definition.id === 'sofortmeldung'
    ? [{ form, kind: 'sofortmeldung', name: versionName(form), cast: SOFORTMELDUNG }]
    : kinds.map((kind) => ({
        form,
        kind,
        name: `${versionName(form)} ${kind}`,
        cast: CASES[kind](),
      }));
/** The last version that asked a payroll field neither of the two newest asks: still in circulation. */
const lastAsking = (id: string): RegisteredForm[] => {
  const asked = (form: RegisteredForm) =>
    new Set(form.definition.sections.flatMap((section) => section.fields).map((f) => f.id));
  const now = [newest(id), previous(id) ?? newest(id)].map(asked);
  const gone = Object.keys(PAYROLL_NEEDS).filter((field) => !now.some((ids) => ids.has(field)));
  const last = allForms
    .filter((form) => form.definition.id === id && gone.some((field) => asked(form).has(field)))
    .sort((a, b) => compareVersions(b.definition.version, a.definition.version))[0];
  return last === undefined ? [] : [last];
};
const GRID: GridCase[] = MAPPED.flatMap((id) => {
  if (WIDE) {
    return allForms
      .filter((form) => form.definition.id === id)
      .flatMap((form) => gridCases(form, Object.keys(CASES) as CaseName[]));
  }
  const frozen = previous(id);
  return [
    ...gridCases(newest(id), COMMON),
    ...(frozen !== undefined && frozen !== newest(id) ? gridCases(frozen, COMMON_PREVIOUS) : []),
    ...lastAsking(id).flatMap((form) => gridCases(form, COMMON_PREVIOUS)),
  ];
}).filter((_, i) => i % parts === part - 1);

interface GridResult {
  /** Field → answer → the cases in which no line of the hand-over carries it. */
  silent: Map<string, Record<string, string[]>>;
  tried: Set<string>;
  /** Questions none of whose samples the app takes: nothing is known of them. */
  untried: string[];
  /** Options the app offers and does not take. */
  refused: string[];
  /** Entries of `SAME_AS_EMPTY` that were needed. */
  excused: Set<unknown>;
  onlyOnTheSheet: string[];
  cases: number;
}
let result: GridResult | undefined;

/** Every question of every case with each of its answers; played once for all tests of part (b). */
function grid(): GridResult {
  if (result !== undefined) return result;
  result = {
    silent: new Map(),
    tried: new Set(),
    untried: [],
    refused: [],
    excused: new Set(),
    onlyOnTheSheet: [],
    cases: 0,
  };
  for (const { form, kind, name, cast } of GRID) {
    const mapping = mappingOf(form);
    if (mapping === undefined) throw new Error(`no mapping for ${name}`);
    const written = writtenBy(mapping);
    const rows = rowsOf(form.definition, mapping);
    const { questionnaire, refused } = fill(form, cast);
    if (refused.length > 0) throw new Error(`${name}: ${refused.join(', ')}`);
    const saidOf = (q: Questionnaire, what: string) => {
      const { lines, result: file } = handOver(q, form, mapping);
      if (onlyOnTheSheet(file) > 0) result?.onlyOnTheSheet.push(`${name}: ${what}`);
      return lines;
    };
    for (const { field, without, answers, refused: not, by } of everyAnswer(
      form,
      questionnaire,
      WIDE,
    )) {
      const needed = PAYROLL_NEEDS[field.id];
      if (needed === undefined && !written.has(field.id)) continue;
      if (answers.length === 0) result.untried.push(`${name}: ${field.id}`);
      if (field.options !== undefined || field.type === 'boolean') {
        result.refused.push(...not.map((option) => `${name}: ${field.id}=${option}`));
      }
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
        const what = `${field.id}=${answer.name}`;
        const more = added(empty, saidOf(answer.questionnaire, what));
        if (carries(more, field, answer.value, rows.get(field.id) ?? [])) continue;
        const excuse = SAME_AS_EMPTY.find(
          ({ field: id, answers: names, kinds, by: openers }) =>
            id === field.id &&
            (names?.includes(answer.name) ?? true) &&
            (kinds?.some((one) => one === kind) ?? true) &&
            (openers?.includes(by) ?? true),
        );
        if (excuse !== undefined) {
          result.excused.add(excuse);
          continue;
        }
        const silent = result.silent.get(field.id) ?? {};
        (silent[answer.name] ??= []).push(name);
        result.silent.set(field.id, silent);
      }
    }
  }
  return result;
}
const LONG = { timeout: 600_000 };

// Audit 2026-12-26: no case had a foreign account, so nobody saw that the net never asked for its BIC.
it.each(MAPPED)('%s: the cases open every question, or a reason says why not', LONG, (id) => {
  const form = newest(id);
  const casts =
    id === 'sofortmeldung' ? [SOFORTMELDUNG] : Object.values(CASES).map((make) => make());
  const asked = new Set<string>();
  for (const cast of casts) {
    const { questionnaire, refused } = fill(form, cast);
    expect(refused).toEqual([]);
    for (const { field } of everyAnswer(form, questionnaire)) asked.add(field.id);
  }
  const all = form.definition.sections.flatMap((section) => section.fields);
  expect(all.map((field) => field.id).filter((field) => !asked.has(field))).toEqual(
    Object.keys(NEVER_ASKED[id] ?? {}),
  );
});

describe.skipIf(!HAS_FILE)('(b) the hand-over writes an answer or names it', () => {
  // The first test plays the grid.
  it('plays every question', LONG, () => {
    expect(grid().cases).toBeGreaterThan(500 / parts);
    expect(grid().untried).toEqual([]);
    expect(grid().refused).toEqual([]);
  });
  // Every field of a mapped form is written, asked for here, or stands with the way it reaches a person.
  it.each(MAPPED)('%s: no field is forgotten', (id) => {
    const { definition } = newest(id);
    const mapping = mappingOf(newest(id));
    const ways = NOT_HANDED_OVER[id];
    if (mapping === undefined || ways === undefined) throw new Error(`nothing known of ${id}`);
    const written = writtenBy(mapping);
    const all = definition.sections.flatMap((section) => section.fields);
    const rest = all.filter(({ id: field }) => !written.has(field) && !(field in PAYROLL_NEEDS));
    const { person, ...others } = ways;
    const listed = [...Object.keys(person), ...Object.values(others).flat()];
    expect([...listed].sort()).toEqual(rest.map((field) => field.id).sort());
    expect(Object.entries(person).filter(([, reason]) => reason.length < 15)).toEqual([]);
    // Each way is one the field really takes.
    const read: Record<keyof typeof others, ReadonlySet<string>> = {
      proposal: fieldsNamed(definition.derivations),
      hint: new Set([...fieldsNamed(definition.checkHints), ...withConditionalOptions(all)]),
      exclusion: fieldsNamed(definition.exclusions),
      box: new Set((mapping.inputs ?? []).flatMap((input) => input.context ?? [])),
      gate: fieldsNamed(all.map((field) => field.showIf)),
      same: new Set(definition.consistencyRules.flatMap((rule) => rule.fields)),
    };
    const byId = fieldsById(definition);
    const wrong = Object.entries(others).flatMap(([way, fields]) =>
      fields.filter((field) => {
        const ids = [field, ...(byId.get(field)?.columns ?? []).map((column) => column.id)];
        return !ids.some((one) => read[way as keyof typeof others].has(one));
      }),
    );
    expect(wrong).toEqual([]);
  });
  it.each(Object.keys(PAYROLL_NEEDS))('%s', LONG, (field) => {
    expect(grid().silent.get(field) ?? {}).toEqual({});
    if (parts === 1) expect(grid().tried).toContain(field);
  });
  // A field the mapping writes and no case answers may stop being written without a word.
  it.skipIf(parts > 1).each(MAPPED)('%s: plays every field the mapping writes', LONG, (id) => {
    const mapping = mappingOf(newest(id));
    if (mapping === undefined) throw new Error(`no mapping for ${id}`);
    expect([...writtenBy(mapping)].filter((field) => !grid().tried.has(field))).toEqual([]);
  });
  it('every other answer the mapping writes', LONG, () => {
    const others = [...grid().silent].filter(([field]) => !(field in PAYROLL_NEEDS));
    expect(Object.fromEntries(others)).toEqual({});
  });
  it.skipIf(parts > 1)('needs every excuse', LONG, () => {
    const played = new Set(GRID.map((one) => one.kind));
    const unused = SAME_AS_EMPTY.filter(
      (entry) =>
        !grid().excused.has(entry) &&
        entry.by === undefined &&
        (entry.kinds?.some((kind) => played.has(kind)) ?? true),
    );
    expect(unused).toEqual([]);
  });
  it('shows no value on the sheet that the file lacks', LONG, () => {
    expect(grid().onlyOnTheSheet.slice(0, 5)).toEqual([]);
  });
  // Audit 2026-12-26: read from the mapping alone, a constant that lost its condition belongs to nobody
  // or to the wrong role, and nothing below would miss it. So the conditions stand here as well.
  it.each(mappings.map((mapping) => [`${mapping.form} ${mapping.formVersion ?? ''}`, mapping]))(
    '%s: every constant hangs on the answer it stands for',
    (name, mapping) => {
      const expected = CONSTANTS[name] ?? CONSTANTS[mapping.form] ?? [];
      expect([...constantsOf(mapping)].sort()).toEqual([...expected].sort());
    },
  );
  // Audit 2026-12-26: a constant stood in for the answer of a person whose part was missing. Every
  // version, for the frozen ones have a mapping of their own.
  const mapped = allForms.filter((form) => MAPPED.includes(form.definition.id));
  it.each(mapped.map((form) => [versionName(form), form] as const))(
    '%s: a part alone brings no value for another one and says which is missing',
    (_name, form) => {
      const { definition } = form;
      const mapping = mappingOf(form);
      if (mapping === undefined) throw new Error('no mapping');
      const rolesAt = rolesPerValue(definition, mapping);
      const cast = definition.id === 'sofortmeldung' ? SOFORTMELDUNG : CASES.feste();
      const { questionnaire } = fill(form, cast);
      // Without any answer, and nothing typed by the Kanzlei, a value would be made up.
      const nothing = buildLugImport({ ...questionnaire, parts: {} }, definition, mapping, {});
      expect(nothing.sheet.filter(({ value }) => value !== '').length, 'no part').toBe(0);
      for (const [role, parts] of Object.entries(questionnaire.parts)) {
        const alone = { ...questionnaire, parts: { [role]: parts } };
        const { result: said } = handOver(alone, form, mapping);
        const foreign = said.sheet.filter(
          ({ mask, field, value }) =>
            value !== '' && rolesAt.get(rowKey(mask, field))?.has(role) !== true,
        );
        // Only a count: no name of the program's fields.
        expect(foreign.length, role).toBe(0);
        const others = definition.roles.filter(
          ({ id }) => id !== role && questionnaire.parts[id] !== undefined,
        );
        expect(others.length).toBeGreaterThan(0);
        for (const { label } of others) {
          expect(said.problems.join('\n')).toContain(`Der Teil „${label}“ fehlt`);
        }
      }
    },
  );
});

// --- (c) ------------------------------------------------------------------------------------------

const told = new Map<string, string[]>();
/** The messages of a case, worked out once: many contradictions share the case without one. */
function messagesOf(form: RegisteredForm, cast: Cast, later: Cast = {}): string[] {
  const key = `${form.definitionHash} ${JSON.stringify([cast, later])}`;
  const lines = told.get(key) ?? messages(form, changedLater(form, fill(form, cast), later));
  told.set(key, lines);
  return lines;
}

/**
 * What the app says only of the contradiction. The mark of a rare case names nothing; it counts apart,
 * and only where the case without the contradiction does not carry it.
 */
function said(form: RegisteredForm, { wrong, right, about, later }: Contradiction) {
  const before = new Set(messagesOf(form, right));
  const only = messagesOf(form, wrong, later).filter((line) => !before.has(line));
  return {
    named: only.some(
      (line) => line !== RARE_CASE && (line.startsWith('refused') || about.test(line)),
    ),
    marked: only.includes(RARE_CASE),
  };
}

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
      // Each option against the next one; NETZ=weit against every other.
      return given
        .slice(0, 12)
        .flatMap((a, i) => given.slice(i + 1, WIDE ? 12 : i + 2).map((b) => [a, b] as const));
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
};

// A rule that names a field may still never fire; read is not enough.
describe.skipIf(!WIDE || part > 1 || !HAS_FILE)(
  '(a) an answer a rule reads does something somewhere',
  () => {
    it('personalfragebogen', { timeout: 600_000 }, () => {
      const form = newest('personalfragebogen');
      const mapping = mappingOf(form);
      if (mapping === undefined) throw new Error('no mapping');
      const state = (questionnaire: Questionnaire) =>
        JSON.stringify([
          messages(form, { questionnaire, refused: [] }),
          derive(questionnaire, form.definition).map(proposalLine),
          form.definition.roles.map(({ id }) => [...visibleIn(form, questionnaire, id)]),
          handOver(questionnaire, form, mapping).lines,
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
  },
);

const PAIRS: Readonly<Record<string, readonly Contradiction[]>> = {
  personalfragebogen: [...kindsApart, ...PERSONALFRAGEBOGEN],
  ...OTHER_FORMS,
};

describe.skipIf(part > 1)('(c) two answers that cannot both be true are reported', () => {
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
      expect(said(form, pair).named).toBe(true);
    });
  });
  describe.each(Object.entries(PAIRS))('%s', (id, pairs) => {
    it.each(pairs)('$name', (pair) => {
      expect(notPlayed(newest(id), pair)).toEqual([]);
      const { named, marked } = said(newest(id), pair);
      // Where the mark is all there is, the pair says why, and nothing else may name it by now.
      expect({ named, marked: pair.rare !== undefined && marked }).toEqual({
        named: pair.rare === undefined,
        marked: pair.rare !== undefined,
      });
    });
  });
  // Older versions are frozen: what the one before says nothing about, the newest names above.
  it.each(Object.keys(PAIRS).filter((id) => previous(id) !== undefined))(
    '%s: what the version before does not name',
    LONG,
    (id) => {
      const form = previous(id) ?? newest(id);
      const silent = (PAIRS[id] ?? []).filter((pair) => {
        const { named, marked } = said(form, pair);
        return !named && !marked;
      });
      expect(silent.map((pair) => pair.name)).toEqual(PREVIOUS_SILENT[versionName(form)] ?? []);
    },
  );
  // The other direction: an answer that calls for a paper the employer has not ticked.
  it('every paper that may be missing is asked for, or counts as open', () => {
    const field = fieldsById(newest('personalfragebogen').definition).get('agUnterlagen');
    expect(Object.keys(MISSING_PAPER).sort()).toEqual(
      (field?.options ?? []).map((option) => option.id).sort(),
    );
    // What the question promises the employer for a paper without a hint of its own.
    expect(field?.help).toContain(
      'Was nicht angekreuzt ist, sieht die lohnabrechnende Stelle als offen',
    );
    const names = new Set(PERSONALFRAGEBOGEN.map((pair) => pair.name));
    const wrong = Object.values(MISSING_PAPER).filter((entry) =>
      typeof entry === 'string' ? entry.length < 15 : !names.has(entry.pair),
    );
    expect(wrong).toEqual([]);
  });
});
