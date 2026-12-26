// Helpers of the net "no answer goes under" (tests/netz/nichtsGehtUnter.test.ts): what a form
// definition and a payroll mapping read, invented questionnaires, and the messages a reader gets.
import { contradictions } from '../../src/logic/consistency';
import {
  derive,
  isRareCase,
  proposalLine,
  RARE_CASE,
  type DerivationResult,
} from '../../src/logic/derivations';
import { normalizeFieldValue } from '../../src/logic/normalize';
import type { ExportMapping, ExportValue } from '../../src/logic/exportMapping';
import { fieldsById, visibility } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { activeExclusions, checkHints, fillingHints } from '../../src/logic/hints';
import type {
  Condition,
  FieldDefinition,
  FormDefinition,
  Questionnaire,
} from '../../src/logic/model';
import { optionsOf } from '../../src/logic/options';
import {
  createQuestionnaire,
  currentPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { QUESTIONNAIRE_ID } from './sample';

export type Answers = Readonly<Record<string, unknown>>;
/** Answers per role, in the order the roles fill in. */
export type Cast = Readonly<Record<string, Answers>>;

// --- What is read ---------------------------------------------------------------------------------

/** Which options of a field a set of rules names; "*" = the value as a whole. */
type Named = Map<string, Set<string>>;

const WHOLE_LEAVES = ['answered', 'greaterThan', 'onOrBefore', 'startsWith', 'inSet'];

/** The fields a piece of a definition or a mapping names, whatever it asks about them. */
export function fieldsNamed(node: unknown, into = new Set<string>()): ReadonlySet<string> {
  if (Array.isArray(node)) for (const item of node) fieldsNamed(item, into);
  else if (typeof node === 'object' && node !== null) {
    for (const [key, value] of Object.entries(node)) {
      if ((key === 'field' || key === 'valueFrom') && typeof value === 'string') into.add(value);
      if ((key === 'args' || key === 'sum') && Array.isArray(value)) {
        for (const id of value) into.add(String(id));
      }
      fieldsNamed(value, into);
    }
  }
  return into;
}

/** Collects every field a piece of a definition or a mapping names, wherever it stands in it. */
function collect(node: unknown, into: Named): Named {
  if (Array.isArray(node)) {
    for (const item of node) collect(item, into);
    return into;
  }
  if (typeof node !== 'object' || node === null) return into;
  const leaf = node as Record<string, unknown>;
  const add = (field: unknown, option: unknown) => {
    if (typeof field !== 'string') return;
    into.set(field, (into.get(field) ?? new Set()).add(String(option)));
  };
  if (typeof leaf['field'] === 'string') {
    for (const key of ['equals', 'contains']) if (key in leaf) add(leaf['field'], leaf[key]);
    if (Array.isArray(leaf['in'])) for (const option of leaf['in']) add(leaf['field'], option);
    if (WHOLE_LEAVES.some((key) => key in leaf)) add(leaf['field'], '*');
  }
  if (Array.isArray(leaf['args'])) for (const field of leaf['args']) add(field, '*');
  add(leaf['valueFrom'], '*');
  for (const value of Object.values(leaf)) collect(value, into);
  return into;
}

/** A condition in short: "agBefristet=false & !(agAnlass=aenderung)". */
function inShort(condition: Condition): string {
  if ('all' in condition) return condition.all.map(inShort).join(' & ');
  if ('any' in condition) return condition.any.map(inShort).join(' | ');
  if ('not' in condition) return `!(${inShort(condition.not)})`;
  const { field, ...test } = condition;
  return 'equals' in test ? `${field}=${String(test.equals)}` : `${field} ${JSON.stringify(test)}`;
}

/**
 * The constants a mapping writes, each by the condition nearest to it: that of the value, of a list of
 * sources around it, or of its record. "always" where there is none.
 */
export function constantsOf(mapping: ExportMapping): string[] {
  const within = (value: ExportValue, around: Condition | undefined): string[] => {
    const when = value.when ?? around;
    return [
      ...(value.const === undefined ? [] : [when === undefined ? 'always' : inShort(when)]),
      ...(value.first ?? []).flatMap((source) => within(source, when)),
    ];
  };
  return mapping.records.flatMap(({ when, fits, fields }) =>
    fields.flatMap(({ values }) => values.flatMap((value) => within(value, when ?? fits?.when))),
  );
}

const allFields = (definition: FormDefinition) => definition.sections.flatMap((s) => s.fields);

/** Fields whose value reaches a rule, a proposal, a hint, an exclusion or the payroll mapping. */
export function namedByRules(definition: FormDefinition, mapping?: ExportMapping): Named {
  const named = collect(
    [
      definition.checkHints,
      definition.exclusions,
      definition.derivations,
      definition.commonCases,
      definition.validity && { args: [definition.validity.field] },
      definition.consistencyRules.map((rule) => ({ args: rule.fields })),
    ],
    new Map(),
  );
  // What one role takes over from another is compared by the app itself (hint "fromRole:…").
  for (const field of allFields(definition)) {
    if (field.fromRole === undefined || field.fromRole.onlyTaken === true) continue;
    collect({ args: [field.id, field.fromRole.field] }, named);
  }
  // Answers shown next to a box the Kanzlei fills in, and prefilled into it.
  for (const input of mapping?.inputs ?? []) collect({ args: input.context }, named);
  // A value the mapping writes: it stands in the file or is named as not written, whichever option it
  // is; a condition of the mapping names single options.
  collect(mapping, named);
  const text = JSON.stringify(mapping ?? {});
  for (const field of allFields(definition).flatMap((f) => [f, ...(f.columns ?? [])])) {
    if (new RegExp(`\\{"field":"${field.id}"(?!,"(?:equals|in|contains)")`).test(text)) {
      collect({ args: [field.id] }, named);
    }
  }
  return named;
}

/** Fields that decide which questions, answers, notices or roles follow. */
export function namedByQuestions(definition: FormDefinition): Named {
  return collect(
    [
      allFields(definition).map((f) => [
        f.showIf,
        f.requiredIf,
        (f.options ?? []).map((option) => option.showIf),
        (f.columns ?? []).map((column) => [column.showIf, column.requiredIf]),
      ]),
      definition.roles.map((role) => role.requiredIf),
      definition.infoBlocks.map((block) => block.showIf),
    ],
    new Map(),
  );
}

/** Fields nothing but the conditions of other questions read. */
export function gateFields(definition: FormDefinition, mapping?: ExportMapping): string[] {
  const rules = namedByRules(definition, mapping);
  const unread = new Set(unreadFields(definition, mapping).map(({ id }) => id.split('.')[0]));
  return allFields(definition)
    .filter(({ id, columns = [] }) => ![id, ...columns.map((c) => c.id)].some((f) => rules.has(f)))
    .filter(({ id }) => !unread.has(id))
    .map(({ id }) => id);
}

export interface Unread {
  id: string;
  /** Options no rule and no question names; none for a field nothing reads at all. */
  options: string[];
}

const optionIds = (field: FieldDefinition): string[] =>
  field.type === 'boolean'
    ? ['true', 'false']
    : field.optionsFrom !== undefined || field.options === undefined
      ? []
      : optionsOf(field).map((option) => option.id);

/**
 * Fields (columns as "table.column") nothing in the app reads. A field with options is read when at
 * most one of them is unnamed: that one is then the rest ("no", "none of these").
 */
export function unreadFields(definition: FormDefinition, mapping?: ExportMapping): Unread[] {
  const rules = namedByRules(definition, mapping);
  const questions = namedByQuestions(definition);
  const unread = (field: FieldDefinition, id: string): Unread[] => {
    const named = new Set([...(rules.get(field.id) ?? []), ...(questions.get(field.id) ?? [])]);
    if (rules.get(field.id)?.has('*') === true) return [];
    const ids = optionIds(field);
    if (ids.length === 0) return rules.has(field.id) ? [] : [{ id, options: [] }];
    const rest = ids.filter((option) => !named.has(option));
    if (rest.length === ids.length) return [{ id, options: [] }];
    return rest.length > 1 ? [{ id, options: rest }] : [];
  };
  return allFields(definition).flatMap((field) => {
    const columns = (field.columns ?? []).map((column) => ({
      column,
      unread: unread(column, `${field.id}.${column.id}`),
    }));
    const missing = columns.flatMap((c) => c.unread);
    const whole = columns.some((c) => c.unread.length === 0);
    return [...(whole ? [] : unread(field, field.id)), ...missing];
  });
}

// --- Questionnaires -------------------------------------------------------------------------------

export interface Filled {
  questionnaire: Questionnaire;
  /** Answers the app refused with a message, e.g. an end before the start: "field: code". */
  refused: string[];
}

const dataOf = (q: Questionnaire, role: string) => currentPart(q, role)?.data ?? {};

export const visibleIn = (form: RegisteredForm, q: Questionnaire, role: string) =>
  visibility(form.definition, role, dataOf(q, role));

/**
 * Fills the roles in in passes, so the order of the answers does not matter. Answers to questions
 * not asked in this case, or not known to this version of the form, are left out.
 */
export function fill(form: RegisteredForm, cast: Cast): Filled {
  const known = fieldsById(form.definition);
  const refused: string[] = [];
  let questionnaire = createQuestionnaire(QUESTIONNAIRE_ID, form);
  for (const [role, answers] of Object.entries(cast)) {
    const started = startPart(questionnaire, form, role);
    if (!started.ok) throw new Error(`${role}: ${started.code}`);
    questionnaire = started.questionnaire;
    let open = Object.entries(answers).filter(
      ([id, value]) => known.has(id) && value !== undefined,
    );
    for (let before = -1; open.length > 0 && open.length !== before;) {
      before = open.length;
      open = open.filter(([id, value]) => {
        const set = setValue(questionnaire, form, role, id, value);
        if (set.ok) questionnaire = set.questionnaire;
        else if (set.code === 'fieldNotAvailable') return true;
        else refused.push(`${id}: ${set.code}`);
        return false;
      });
    }
  }
  return { questionnaire, refused };
}

/** The same questionnaire after one role changed answers later, everything else kept as it was. */
export function changedLater(form: RegisteredForm, filled: Filled, cast: Cast): Filled {
  let { questionnaire } = filled;
  const refused = [...filled.refused];
  for (const [role, answers] of Object.entries(cast)) {
    for (const [id, value] of Object.entries(answers)) {
      const set = setValue(questionnaire, form, role, id, value);
      if (set.ok) questionnaire = set.questionnaire;
      else refused.push(`${id}: ${set.code}`);
    }
  }
  return { questionnaire, refused };
}

// --- Messages -------------------------------------------------------------------------------------

const doubtful = (results: readonly DerivationResult[]) =>
  results.filter((result) => result.check).map(proposalLine);

/** Answers of `cast` that were neither taken nor refused: the question was never asked. */
export function notAsked({ questionnaire, refused }: Filled, cast: Cast): string[] {
  return Object.entries(cast).flatMap(([role, answers]) =>
    Object.keys(answers).filter(
      (id) =>
        answers[id] !== undefined &&
        (dataOf(questionnaire, role)[id] ?? null) === null &&
        !refused.some((line) => line.startsWith(`${id}:`)),
    ),
  );
}

/**
 * Everything said about a questionnaire besides the answers themselves: to the Kanzlei, and to the role
 * that filled in, which reads its hints before it signs.
 */
export function messages(form: RegisteredForm, filled: Filled): string[] {
  const { definition } = form;
  const { questionnaire, refused } = filled;
  const proposals = derive(questionnaire, definition);
  // The rules on equal answers read sealed parts only; what they would say of these drafts:
  const sealedLike = {
    ...questionnaire,
    parts: Object.fromEntries(
      Object.entries(questionnaire.parts).map(([role, parts]) => [
        role,
        parts.map((part) => ({ ...part, seal: part.seal ?? ({} as never) })),
      ]),
    ),
  };
  return [
    ...refused.map((line) => `refused ${line}`),
    ...checkHints(questionnaire, definition).map((hint) =>
      [hint.id, hint.message, hint.detail.join(' ')].join(' '),
    ),
    ...definition.roles
      .filter(({ id }) => currentPart(questionnaire, id))
      .flatMap(({ id }) => fillingHints(questionnaire, definition, id))
      .map((hint) => [hint.id, hint.message, hint.detail.join(' ')].join(' ')),
    ...activeExclusions(questionnaire, definition).map((hint) => hint.message),
    ...contradictions(sealedLike, definition).map((c) => c.message),
    ...doubtful(proposals),
    ...(isRareCase(questionnaire, definition, proposals) ? [RARE_CASE] : []),
  ];
}

/** Answers that open the question `field`, the questions it hangs on included. */
export function opening(definition: FormDefinition, field: FieldDefinition): Answers {
  const known = fieldsById(definition);
  let answers = satisfying(field.showIf);
  for (let depth = 0; depth < 4; depth += 1) {
    const above = Object.keys(answers).map((id) => satisfying(known.get(id)?.showIf));
    answers = { ...(Object.assign({}, ...above) as Answers), ...answers };
  }
  return answers;
}

/** What a condition must be told to hold; "not" is left to the answers it is given with. */
function satisfying(condition: unknown): Answers {
  if (typeof condition !== 'object' || condition === null) return {};
  const node = condition as Record<string, unknown>;
  if (Array.isArray(node['all'])) return Object.assign({}, ...node['all'].map(satisfying));
  if (Array.isArray(node['any'])) return satisfying(node['any'][0]);
  if (typeof node['field'] !== 'string') return {};
  if ('equals' in node) return { [node['field']]: node['equals'] };
  if ('contains' in node) return { [node['field']]: [node['contains']] };
  if (Array.isArray(node['in'])) return { [node['field']]: node['in'][0] };
  // So far only the BIC, asked once there is an IBAN and it is not a German one.
  if (node['answered'] === true) return { [node['field']]: 'AT611904300234573201' };
  return {};
}

// --- The grid of the hand-over --------------------------------------------------------------------

/** Values tried for a field that is no choice; stored form or as typed. */
const TEXT_SAMPLES: Readonly<Record<string, string>> = {
  steuerfaktor: '0,912',
  halbeSchritte: '1,5',
  kldb2010: '71402',
  telefon: '0721 987654',
  email: 'zz@example.org',
  bic: 'COBADEFFXXX',
  steuernummer: '2181508151',
  jahr: '2025',
  ziffern: '77',
  postleitzahlDe: '54321',
};

const firstAccepted = (column: FieldDefinition) =>
  samples(column).find((value) => normalizeFieldValue(column, value).ok) ?? null;

/** Every option of a field, or the samples of a value; three entries of a long official list. */
export function samples(field: FieldDefinition): unknown[] {
  switch (field.type) {
    case 'boolean':
      return [true, false];
    case 'choice': {
      const ids = optionsOf(field).map((option) => option.id);
      return field.optionsFrom === undefined
        ? ids
        : [ids[0], ids[Math.floor(ids.length / 2)], ids.at(-1)];
    }
    case 'multiChoice':
      return optionsOf(field).map((option) => [option.id]);
    case 'text':
      return [TEXT_SAMPLES[field.textFormat ?? ''] ?? (field.suggestionsFrom ? 'Zzz' : 'Zettel')];
    case 'date':
      return ['2026-05-04', '2025-05-04'];
    case 'month':
      return ['2027-05', '2025-05'];
    case 'money':
      return ['123.45'];
    case 'number':
      return ['7', '20', '50', '1'];
    case 'iban':
      // The second opens the BIC, which no case asked for with a German account (audit 2026-12-26).
      return ['DE02120300000000202051', 'AT611904300234573201'];
    case 'betriebsnummer':
      return ['12345671'];
    case 'taxId':
      return ['86095742719'];
    case 'svNumber':
      return ['65170590M520'];
    case 'repeatGroup':
      return [
        [
          Object.fromEntries([
            ['rowId', 'r1'],
            ...(field.columns ?? []).map((column) => [column.id, firstAccepted(column)] as const),
          ]),
        ],
      ];
    default:
      return [];
  }
}

export const sampleName = (value: unknown): string =>
  Array.isArray(value) ? (typeof value[0] === 'string' ? value[0] : 'a row') : String(value);

export interface Tried {
  field: FieldDefinition;
  /** The questionnaire without an answer to the field. */
  without: Questionnaire;
  answers: { name: string; value: unknown; questionnaire: Questionnaire; opens: boolean }[];
  /** The answer that opened the question ("field=answer"), empty where it was asked anyway. */
  by: string;
  /** Samples the app does not take, by name. */
  refused: string[];
}

/** Answers that make it another case: each kind of employment has a case of its own. */
const OTHER_CASE = new Set(['agBeschaeftigungsart', 'artLautVereinbarung', 'agPraktikumArt']);

/**
 * Every question asked in this case, and those an answer opens, with each of its answers: one answer
 * changed at a time, everything else as filled in. An opened question is played once, `perOpener` once
 * for every answer that opens it.
 */
export function* everyAnswer(
  form: RegisteredForm,
  filled: Questionnaire,
  perOpener = false,
): Generator<Tried> {
  const fields = allFields(form.definition);
  for (const { id: role } of form.definition.roles) {
    if (Object.keys(dataOf(filled, role)).length === 0) continue;
    const seen = new Set<string>();
    const asked = (q: Questionnaire) => {
      const visible = visibleIn(form, q, role);
      return fields.filter((field) => field.role === role && visible.get(field.id) === true);
    };
    let queue = asked(filled).map((field) => ({ field, base: filled, by: '' }));
    while (queue.length > 0) {
      const next: typeof queue = [];
      for (const { field, base, by } of queue) {
        const key = perOpener ? `${field.id} ${by}` : field.id;
        if (seen.has(key)) continue;
        seen.add(key);
        const emptied = setValue(base, form, role, field.id, null);
        if (!emptied.ok) continue;
        const before = new Set(asked(base).map((f) => f.id));
        const refused: string[] = [];
        const answers = samples(field).flatMap((value) => {
          const set = setValue(base, form, role, field.id, value);
          if (!set.ok) {
            refused.push(sampleName(value));
            return [];
          }
          const opened = asked(set.questionnaire).filter((f) => !before.has(f.id));
          if (!OTHER_CASE.has(field.id)) {
            const opener = `${field.id}=${sampleName(value)}`;
            next.push(...opened.map((f) => ({ field: f, base: set.questionnaire, by: opener })));
          }
          return [
            {
              name: sampleName(value),
              value,
              questionnaire: set.questionnaire,
              opens: opened.length > 0,
            },
          ];
        });
        yield { field, without: emptied.questionnaire, answers, refused, by };
      }
      queue = next;
    }
  }
}
