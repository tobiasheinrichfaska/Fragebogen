// Master data of a station (e.g. company name, Betriebsnummer), reused in every form that names the
// same key (`FieldDefinition.masterData`, or one key per case in `masterDataCases`). They travel in
// the station's bookmark link (masterDataLink.ts); the app stores them nowhere but with an interrupted
// questionnaire (resume.ts). A record from a link is untrusted and goes through setValue exactly like
// typed input; every value that cannot be used is reported with its reason, never dropped silently.
//
// A link value is a preselection (Tobias 2026-11-03): it fills a question as soon as the question
// is available — a conditional one once its condition holds — and follows the case while nobody
// changes it (a later link without its key leaves it alone); an answer the person gave, changed or
// cleared is never touched again. The draft marks which values are the link's (Part.preset, Tobias
// 2026-11-14), so this holds after an interim file, too.
//
// A link that opens a form may preselect any other single answer of it, too (Tobias 2026-12-26:
// „beliebige Informationen als Vorbelegung“): under `feld.<field id>`, for that form alone. Such a
// value is no master datum: it says nothing about the firm, and no answer of a questionnaire ever
// goes into the next link under such a key.
import { evaluateCondition } from './conditions';
import { fieldsOfRole, visibility, type PartData } from './form';
import { ID } from './formDefinition';
import { organiserOf } from './flowGuide';
import type { RegisteredForm } from './formRegistry';
import { isPlainObject } from './jcs';
import type {
  FieldDefinition,
  FieldId,
  FieldType,
  FieldValue,
  FormDefinition,
  Questionnaire,
  RoleId,
} from './model';
import { normalizeFieldValue } from './normalize';
import {
  columnsFromText,
  columnsText,
  joinColumns,
  readPayroll,
  storedPayroll,
  type PayrollColumn,
} from './payrollTable';
import {
  currentPart,
  markPreset,
  presetOf,
  resetPreset,
  setValue,
  type TransitionCode,
} from './questionnaire';

/** Remembered master data: key → normalised value. */
export type MasterData = Record<string, FieldValue>;

/** Yes/no master data travel as text in the link (Tobias 2026-10-30: firm attributes). */
export const MASTER_DATA_YES = 'ja';
export const MASTER_DATA_NO = 'nein';

/** Key of a single answer in the link; no other key holds a point. */
const FIELD_KEY = 'feld.';
export const fieldKey = (id: FieldId): string => `${FIELD_KEY}${id}`;
/** The field a `feld.…` key names; undefined for a master datum. */
export const fieldOfKey = (key: string): FieldId | undefined =>
  key.startsWith(FIELD_KEY) ? key.slice(FIELD_KEY.length) : undefined;
/** What a key of a link looks like: an id, or `feld.` and one. */
export const LINK_KEY = new RegExp(`^(?:feld\\.)?${ID.source.slice(1)}`);

/** A key a field can carry: its fixed key, or one of its cases. */
export interface MasterDataKey {
  key: string;
  /** Case heading (`masterDataCases`); the field label otherwise. */
  label: string;
  /** Answers that fit the case; every option otherwise. */
  options?: readonly string[];
}

/**
 * Master data no form asks for any more, with what they were (Tobias 2026-12-26: the Kanzlei has them).
 * An older link still holds them; they are passed over, and the page that changes a link leaves them out.
 */
export const RETIRED_MASTER_DATA: Readonly<Record<string, string>> = {
  steuernummer: 'Steuernummer',
  tarifvertrag: 'Tarifvertrag',
  gefahrtarifstelle: 'Gefahrtarifstelle',
  sozialkassen: 'Sozialkassen',
  sozialkasseAndere: 'Andere Sozialkasse',
};

/** Answers a link cannot carry: they are no single text. */
const NOT_SINGLE: ReadonlySet<FieldType> = new Set([
  'repeatGroup',
  'calendar',
  'file',
  'payrollTable',
]);

/**
 * Questions about one person or case whose published version does not say so (`personal`): the days one
 * helper worked, kept for the next one, gave a wrong proposal without a word (audit 2026-12-27).
 */
const ONE_PERSON_ONLY: Readonly<Record<string, readonly FieldId[]>> = {
  personalfragebogen: ['agKurzfristigArbeitstage'],
};
const isOnePersonOnly = (definition: FormDefinition, id: FieldId): boolean =>
  new Map(Object.entries(ONE_PERSON_ONLY)).get(definition.id)?.includes(id) === true;

/**
 * The questions a link may preselect by their id (`fieldKey`): the single answers of the stations that
 * prepare the questionnaire — those with master data and the one that hands it on (`organiserOf`).
 * Never those of the person who only declares for themself: that part is their own statement, and
 * data of a person do not belong in a bookmark. Not a question with a key of its own, and none whose
 * answer comes from another station (`fromRole`, e.g. the employee's name at the employer). Not a month
 * that moves on with every report either: the link would keep it for good.
 */
export function presettableFields(definition: FormDefinition): FieldDefinition[] {
  const fields = definition.sections.flatMap((section) => section.fields);
  const roles = new Set([
    organiserOf(definition)?.id,
    ...fields.filter((field) => masterDataKeysOf(field).length > 0).map((field) => field.role),
  ]);
  return fields.filter(
    (field) =>
      roles.has(field.role) &&
      !NOT_SINGLE.has(field.type) &&
      field.computed === undefined &&
      field.fromRole === undefined &&
      field.carryOver !== 'nextMonth' &&
      !isOnePersonOnly(definition, field.id) &&
      masterDataKeysOf(field).length === 0,
  );
}

/** The fields whose `feld.…` value of the record this version cannot use: unknown, or none of those. */
export function unusableFieldKeys(definition: FormDefinition, record: MasterData): FieldId[] {
  const usable = new Set(presettableFields(definition).map((field) => field.id));
  return Object.keys(record)
    .flatMap((key) => fieldOfKey(key) ?? [])
    .filter((id) => !usable.has(id))
    .sort();
}

/**
 * The link's data for a questionnaire of this form: the master data hold for every form, a single
 * answer only for the one the link opens — in another form the same id may ask something else.
 */
export function linkDataFor(
  link: { data?: MasterData | undefined; form?: string | undefined },
  formId: string,
): MasterData | undefined {
  if (link.data === undefined || link.form === formId) return link.data;
  return withoutSingle(link.data);
}

/** The fields the record has a value for, as far as the form can use it. */
function fieldsIn(definition: FormDefinition, record: MasterData): FieldDefinition[] {
  return [
    ...definition.sections
      .flatMap((section) => section.fields)
      .filter((field) => masterDataKeysOf(field).some(({ key }) => Object.hasOwn(record, key))),
    ...presettableFields(definition).filter((field) => Object.hasOwn(record, fieldKey(field.id))),
  ];
}

/**
 * Labels of the roles that carry master data, in role order — whom a link prefills: the employer
 * in the Sofortmeldung, the Kanzlei in the SEPA-Mandat (2026-11-05: the texts said "Arbeitgeber").
 * With a `record` only the roles it has data for.
 */
export function masterDataRoleLabels(definition: FormDefinition, record?: MasterData): string[] {
  const fields = record
    ? fieldsIn(definition, record)
    : definition.sections
        .flatMap((section) => section.fields)
        .filter((field) => masterDataKeysOf(field).length > 0);
  const owners = new Set(fields.map((field) => field.role));
  return definition.roles.filter((role) => owners.has(role.id)).map((role) => role.label);
}

/** Those roles quoted for a sentence ("… sobald der Teil „Arbeitgeber“ …"): „A“ und „B“. */
export function masterDataRolesText(definition: FormDefinition, record?: MasterData): string {
  const labels = masterDataRoleLabels(definition, record).map((label) => `„${label}“`);
  return labels.length <= 1
    ? (labels[0] ?? '')
    : `${labels.slice(0, -1).join(', ')} und ${labels[labels.length - 1] ?? ''}`;
}

/** Whether the record has a value for one of the role's questions. */
export function masterDataForRole(
  definition: FormDefinition,
  role: RoleId,
  record: MasterData,
): boolean {
  return fieldsIn(definition, record).some((field) => field.role === role);
}

/** Every key of a link that one of the role's questions reads. */
export function masterDataKeysForRole(
  definition: FormDefinition,
  role: RoleId,
): ReadonlySet<string> {
  return new Set([
    ...fieldsOfRole(definition, role).flatMap((field) =>
      masterDataKeysOf(field).map(({ key }) => key),
    ),
    ...presettableFields(definition)
      .filter((field) => field.role === role)
      .map((field) => fieldKey(field.id)),
  ]);
}

export function masterDataKeysOf(field: FieldDefinition): MasterDataKey[] {
  if (field.masterData !== undefined) return [{ key: field.masterData, label: field.label }];
  return (field.masterDataCases ?? []).map((entry) => ({
    key: entry.key,
    label: entry.label,
    ...(entry.options === undefined ? {} : { options: entry.options }),
  }));
}

/** The key the field carries with these answers: the fixed key or the first case that holds. */
export function masterDataKeyFor(
  field: FieldDefinition,
  valueOf: (id: FieldId) => FieldValue,
): MasterDataKey | undefined {
  if (field.masterData !== undefined) return { key: field.masterData, label: field.label };
  const entry = field.masterDataCases?.find((candidate) =>
    evaluateCondition(candidate.when, valueOf),
  );
  if (!entry) return undefined;
  return {
    key: entry.key,
    label: entry.label,
    ...(entry.options === undefined ? {} : { options: entry.options }),
  };
}

const fits = (key: MasterDataKey, value: FieldValue) =>
  key.options === undefined ||
  (typeof value === 'string' && key.options.includes(value)) ||
  (Array.isArray(value) && value.every((v) => typeof v === 'string' && key.options?.includes(v)));

/**
 * Separator of a multiple choice in the link (Tobias 2026-11-26: „Mehrfachauswahl passt in einen
 * Link, indem alle Werte aufgezählt werden“): the chosen option ids, e.g. „sokaBau,ukbBayern“.
 * Option ids never hold a comma (ID pattern), so the list reads back unambiguously.
 */
export const MASTER_DATA_LIST_SEPARATOR = ',';

/**
 * A stored answer as it travels in the link: yes/no as "ja"/"nein", a multiple choice as its
 * option ids joined by commas, of a payroll table its columns, one a line — never its people.
 */
export function linkValue(value: FieldValue): FieldValue {
  if (isPlainObject(value)) return columnsText(readPayroll(value).columns);
  if (Array.isArray(value)) return value.join(MASTER_DATA_LIST_SEPARATOR);
  return typeof value === 'boolean' ? (value ? MASTER_DATA_YES : MASTER_DATA_NO) : value;
}

/** A link value as the field stores it (setValue still checks it). */
export function storedValue(field: { type: string }, value: unknown): unknown {
  if (field.type === 'multiChoice') {
    return typeof value === 'string' ? value.split(MASTER_DATA_LIST_SEPARATOR) : value;
  }
  if (field.type === 'payrollTable') {
    const columns = typeof value === 'string' ? columnsFromText(value) : undefined;
    return columns ? storedPayroll({ columns, rows: [] }) : value;
  }
  if (field.type !== 'boolean') return value;
  return value === MASTER_DATA_YES ? true : value === MASTER_DATA_NO ? false : value;
}

function visibleValues(definition: FormDefinition, role: RoleId, data: PartData) {
  const visible = visibility(definition, role, data);
  return (id: FieldId): FieldValue => (visible.get(id) === true ? (data[id] ?? null) : null);
}

/**
 * The role's master data in this part: answered, available fields only, each under the key its
 * case names (an answer that does not fit the case is left out), yes/no as "ja"/"nein". A stored
 * value that is no text a link can carry — only a crafted file holds one — is left out, too. `unseen`: the
 * form's preselections nobody has looked at (session.ts, `neverShown`) are no answers: what a link holds
 * is not asked again (Tobias 2026-12-26).
 */
export function masterDataOf(
  definition: FormDefinition,
  role: RoleId,
  data: PartData,
  unseen: ReadonlySet<FieldId> = new Set(),
): MasterData {
  const valueOf = visibleValues(definition, role, data);
  return Object.fromEntries(
    fieldsOfRole(definition, role).flatMap((field) => {
      if (unseen.has(field.id)) return [];
      const value = valueOf(field.id);
      const key = masterDataKeyFor(field, valueOf);
      if (key === undefined || value === null || !fits(key, value)) return [];
      if (Array.isArray(value) && !value.every((entry) => typeof entry === 'string')) return [];
      const text = linkValue(value);
      return typeof text === 'string' && text !== '' ? [[key.key, text]] : [];
    }),
  );
}

/** The stations whose answers prepare a questionnaire: those with master data. */
const preparing = (definition: FormDefinition): ReadonlySet<RoleId> =>
  new Set(
    definition.sections
      .flatMap((section) => section.fields)
      .filter((field) => masterDataKeysOf(field).length > 0)
      .map((field) => field.role),
  );

/**
 * Whether „Vorlage erstellen“ is offered: the form says what is about one person only (`personal`), and a
 * station that prepares the questionnaire has begun. While a role fills in (`filling`), only such a
 * station is offered it, never the person the questionnaire is about.
 */
export function offersTemplate(
  questionnaire: Questionnaire,
  latest: FormDefinition,
  filling?: RoleId,
): boolean {
  if (!latest.sections.some((section) => section.fields.some((field) => field.personal))) {
    return false;
  }
  return [...preparing(latest)].some(
    (role) =>
      (filling === undefined || filling === role) && currentPart(questionnaire, role) !== undefined,
  );
}

export interface Template {
  /** What the link holds: the firm's master data and the other answers to preselect. */
  data: MasterData;
  /** Answered, but not in it, because they are about this one person or case. */
  personal: FieldId[];
  /** Answered, but not in it, because a link cannot carry a table. */
  tables: FieldId[];
  /** Answered, but not in it, because the link has a key for this answer in other cases only. */
  otherCase: FieldId[];
}

/**
 * „Vorlage erstellen“ (Tobias 2026-12-26): what the stations that prepare the questionnaire have answered,
 * as the data of a link that opens a new one. `latest` is the version that link opens: it says which
 * questions a link may preselect and which are about one person (`personal`). Nothing another station
 * answered or gave. An answer equal to the form's preselection counts, because what the link holds is not
 * asked again; one nobody has looked at (`unseen`, session.ts `neverShown`) does not. `remembered`: the link
 * this questionnaire was begun with, for what does not come up in it.
 */
export function templateOf(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  latest: FormDefinition,
  remembered: MasterData = {},
  unseen: (role: RoleId) => ReadonlySet<FieldId> = () => new Set(),
): Template {
  const open = new Map(presettableFields(latest).map((field) => [field.id, field]));
  const newest = new Map(
    latest.sections.flatMap((section) => section.fields).map((field) => [field.id, field]),
  );
  const kept = Object.entries(remembered).filter(
    ([key]) =>
      !Object.hasOwn(RETIRED_MASTER_DATA, key) && !isOnePersonOnly(latest, fieldOfKey(key) ?? ''),
  );
  const template: Template = {
    data: Object.fromEntries(kept),
    personal: [],
    tables: [],
    otherCase: [],
  };
  const stations = preparing(latest);
  for (const { id: role } of definition.roles) {
    const part = currentPart(questionnaire, role);
    if (!part || !stations.has(role)) continue;
    const untold = unseen(role);
    const valueOf = visibleValues(definition, role, part.data);
    const own = masterDataOf(definition, role, part.data, untold);
    const visible = visibility(definition, role, part.data);
    for (const field of fieldsOfRole(definition, role)) {
      if (visible.get(field.id) !== true) continue;
      // What stands here now replaces the link's value, also where that is nothing any more.
      Reflect.deleteProperty(template.data, fieldKey(field.id));
      const key = masterDataKeyFor(field, valueOf)?.key;
      // A preselection nobody has looked at says nothing against the link's value.
      if (key !== undefined && !untold.has(field.id)) Reflect.deleteProperty(template.data, key);
      const value = part.data[field.id] ?? null;
      const target = newest.get(field.id);
      if (value === null || target === undefined || untold.has(field.id)) continue;
      if (
        target.personal === true ||
        target.fromRole !== undefined ||
        isOnePersonOnly(latest, field.id)
      ) {
        if (!same(value, target.initial ?? null)) template.personal.push(field.id);
      } else if (field.type === 'repeatGroup') {
        if (Array.isArray(value) && value.length > 0) template.tables.push(field.id);
      } else if (open.has(field.id)) {
        const text = linkValue(value);
        if (typeof text === 'string' && text !== '') template.data[fieldKey(field.id)] = text;
      } else if (
        masterDataKeysOf(target).length > 0 &&
        !(key !== undefined && Object.hasOwn(own, key)) &&
        !same(value, target.initial ?? null)
      ) {
        template.otherCase.push(field.id);
      }
    }
    for (const [key, value] of Object.entries(own)) {
      if (!Object.hasOwn(RETIRED_MASTER_DATA, key)) template.data[key] = value;
    }
  }
  return template;
}

/**
 * Whether the questionnaire already holds master data that differ from the record's, in any part: then
 * the record may be another firm's. The form's own preselections say nothing about the firm, nor does
 * a value of the record the field refuses, nor the wage types, nor a single answer (`fieldKey`): 30 days of holiday instead
 * of 28 is another person, not another firm.
 */
export function holdsOtherMasterData(
  questionnaire: Questionnaire,
  { definition }: RegisteredForm,
  record: MasterData,
): boolean {
  return definition.roles.some(({ id: role }) => {
    const part = currentPart(questionnaire, role);
    if (!part) return false;
    const valueOf = visibleValues(definition, role, part.data);
    return fieldsOfRole(definition, role).some((field) => {
      const present = valueOf(field.id);
      const key = masterDataKeyFor(field, valueOf)?.key;
      if (key === undefined || present === null || !Object.hasOwn(record, key)) return false;
      if (presetOf(part, field.id) === 'initial') return false;
      // Every report may add a wage type; that is no other firm.
      if (field.type === 'payrollTable') return false;
      const given = normalizeFieldValue(field, storedValue(field, record[key]));
      return given.ok && !same(present, given.value);
    });
  });
}

const withoutSingle = (record: MasterData): MasterData =>
  Object.fromEntries(Object.entries(record).filter(([key]) => fieldOfKey(key) === undefined));

/**
 * The link's data for a questionnaire opened from a file or continued: without its single answers
 * (`fieldKey`) where one of them differs from what stands there, because the link is another template then.
 */
export function withoutOtherTemplate(
  questionnaire: Questionnaire,
  { definition }: RegisteredForm,
  record: MasterData,
): MasterData {
  const differs = presettableFields(definition).some((field) => {
    const key = fieldKey(field.id);
    const part = currentPart(questionnaire, field.role);
    const present = part?.data[field.id] ?? null;
    if (!Object.hasOwn(record, key) || present === null) return false;
    if (presetOf(part, field.id) === 'initial') return false;
    const given = normalizeFieldValue(field, storedValue(field, record[key]));
    return given.ok && !same(present, given.value);
  });
  return differs ? withoutSingle(record) : record;
}

/**
 * The master data of a questionnaire continued: those of the link it was begun with (`kept`) with
 * what the link opened now (`visit`) adds. Undefined where the two contradict each other, or the
 * questionnaire holds other values for what `visit` adds: then they may be another firm's. The single
 * answers (`fieldKey`) of a link that says something else there belong to another template: none of
 * them goes into this questionnaire, where nobody would be asked about them (audit 2026-12-27).
 */
export function joinedMasterData(
  kept: MasterData,
  visit: MasterData,
  questionnaire: Questionnaire,
  form: RegisteredForm,
): MasterData | undefined {
  const added: MasterData = {};
  const differs = (key: string, value: FieldValue) =>
    Object.hasOwn(kept, key) && !same(value, kept[key] ?? null);
  const other = Object.entries(visit).some(
    ([key, value]) => fieldOfKey(key) !== undefined && differs(key, value),
  );
  const visited = other ? withoutSingle(visit) : withoutOtherTemplate(questionnaire, form, visit);
  for (const [key, value] of Object.entries(visited)) {
    if (!Object.hasOwn(kept, key)) added[key] = value;
    else if (differs(key, value)) return undefined;
  }
  return holdsOtherMasterData(questionnaire, form, added) ? undefined : { ...kept, ...added };
}

/**
 * The link for next time: the loaded record with this part's master data on top — keys of other
 * forms stay, the current answers win, an unanswered field keeps the remembered value. The single
 * answers (`fieldKey`) stay as they stood in the link: what this questionnaire says there, e.g. one
 * person's wage, never gets into it.
 */
export function mergedMasterData(
  remembered: MasterData | undefined,
  definition: FormDefinition,
  role: RoleId,
  data: PartData,
  unseen?: ReadonlySet<FieldId>,
): MasterData {
  return { ...(remembered ?? {}), ...masterDataOf(definition, role, data, unseen) };
}

export const MASTER_DATA_FILL_STATES = ['filled', 'released', 'refused'] as const;

/**
 * What the link did with a field in this session: `filled` (the value is the link's), `released`
 * (the field holds an answer — given, changed or cleared by a person — and is never touched
 * again), `refused` (the form did not accept the value; tried again only for another key).
 * These decide what applyMasterData fills, so pass them on: they keep a link value the person
 * emptied from coming back and a refused one from being tried again, and let each field be reported
 * once. They last only while the questionnaire is open, an interruption included (resume.ts); whether
 * a present value is the link's is marked in the draft itself (Part.preset), so that holds after an
 * interim file, too.
 */
export interface MasterDataFill {
  key: string;
  value: FieldValue;
  state: (typeof MASTER_DATA_FILL_STATES)[number];
}
export type MasterDataFills = Readonly<Record<FieldId, MasterDataFill>>;

export interface MasterDataSkip {
  fieldId: FieldId;
  key: string;
  code: TransitionCode;
  detail: readonly string[];
}

export type MasterDataResult =
  | {
      ok: true;
      questionnaire: Questionnaire;
      fills: MasterDataFills;
      /** Fields filled from the record in this pass. */
      applied: FieldId[];
      /** Fields whose link value no longer fits the case and went back to the preselection. */
      cleared: FieldId[];
      /** Fields that already had an answer; the answer is kept. */
      kept: FieldId[];
      /** Those of them whose answer is another than the link's. */
      differing: FieldId[];
      /** Wage types of the link the table has no room for. */
      columnsLeft: PayrollColumn[];
      /** Remembered values the form refused (e.g. wrong format) — to be shown to the user. */
      skipped: MasterDataSkip[];
    }
  | { ok: false; code: 'noDraft' | 'invalidRecord' };

/**
 * Whether a link value still belongs to the key that now applies: the one it was filled under, or —
 * filled before the questionnaire was opened, so the key is not known — one whose options it fits.
 */
const holdsFor = (key: MasterDataKey, value: FieldValue, fill: MasterDataFill | undefined) =>
  fill === undefined ? fits(key, value) : fill.key === key.key;

/**
 * A payroll table with the wage types of the link it lacks: the Kanzlei may have added some since last
 * month. Only once, so a column somebody removes afterwards stays away.
 */
function withLinkColumns(present: FieldValue, linked: unknown) {
  const table = readPayroll(present);
  const { columns, left } = joinColumns(table.columns, readPayroll(linked).columns);
  return { table: storedPayroll({ ...table, columns }), left };
}

const same = (a: FieldValue, b: FieldValue) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Fills the available master-data fields of the role's open draft from a remembered record, in
 * form order (a filled answer may open the next question). Call it on entering the role and after
 * every answer with the `fills` it returned. Only an empty field or one holding a preselection
 * (the form's or the link's own, Part.preset) is filled — never a value a person gave or changed;
 * a link value a person emptied stays empty while the questionnaire is open. The filled value is
 * marked as the link's. Keys of other forms are ignored; single answers (`fieldKey`) must be those of
 * a link for this very form (`linkDataFor`).
 */
export function applyMasterData(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  role: RoleId,
  stored: unknown,
  previous: MasterDataFills = {},
): MasterDataResult {
  if (!isPlainObject(stored)) return { ok: false, code: 'invalidRecord' };
  if (currentPart(questionnaire, role)?.status !== 'draft') return { ok: false, code: 'noDraft' };
  const { definition } = form;
  let q = questionnaire;
  const fills: Record<FieldId, MasterDataFill> = { ...previous };
  const applied: FieldId[] = [];
  const cleared: FieldId[] = [];
  const kept: FieldId[] = [];
  const differing: FieldId[] = [];
  const columnsLeft: PayrollColumn[] = [];
  const skipped: MasterDataSkip[] = [];
  const presettable = new Set(presettableFields(definition).map((field) => field.id));
  for (const field of fieldsOfRole(definition, role)) {
    const part = currentPart(q, role);
    const single: MasterDataKey | undefined = presettable.has(field.id)
      ? { key: fieldKey(field.id), label: field.label }
      : undefined;
    // Any question may be named by a link: only those it did name are looked at.
    const named = single
      ? Object.hasOwn(stored, single.key) || presetOf(part, field.id) === 'link'
      : masterDataKeysOf(field).length > 0;
    if (!named) continue;
    const data = part?.data ?? {};
    if (visibility(definition, role, data).get(field.id) !== true) continue;
    const mark = presetOf(part, field.id);
    const present = data[field.id];
    const choice = single ?? masterDataKeyFor(field, visibleValues(definition, role, data));
    const target = choice !== undefined && Object.hasOwn(stored, choice.key) ? choice : undefined;
    const fill = fills[field.id];
    // Empty is no answer: a field never answered, left empty or signed empty in an earlier version
    // is filled — except one emptied in this session after the link had filled it (the person
    // took the link's value out; `fills` remembers that while the questionnaire is open).
    const clearedHere = present === null && mark === undefined && fill !== undefined;
    if (clearedHere && fill.state !== 'refused') {
      fills[field.id] = { ...fill, value: null, state: 'released' };
      continue;
    }
    if (present !== undefined && present !== null && mark !== 'initial' && mark !== 'link') {
      // An answer — given or changed — is never touched (Tobias 2026-11-14).
      if (target !== undefined && fill?.state !== 'released') {
        // Filled from this link before, the table lacks only what somebody took out.
        const linked = storedValue(field, stored[target.key]);
        const more =
          field.type === 'payrollTable' && fill?.state !== 'filled'
            ? withLinkColumns(present, linked)
            : undefined;
        columnsLeft.push(...(more?.left ?? []));
        const joined = more?.table ?? present;
        if (field.type !== 'payrollTable') {
          const given = normalizeFieldValue(field, linked);
          if (given.ok && !same(present, given.value)) differing.push(field.id);
        }
        const result = same(joined, present)
          ? undefined
          : setValue(q, form, role, field.id, joined);
        if (result?.ok) {
          q = result.questionnaire;
          applied.push(field.id);
        } else kept.push(field.id);
        fills[field.id] = { key: target.key, value: joined, state: 'released' };
      }
      continue;
    }
    if (!target) {
      // The record says nothing about the value of an earlier link (e.g. the link of another form):
      // it stays while its key still applies (audit 2026-12-24).
      const inPlace = mark === 'link' ? (present ?? null) : null;
      if (choice !== undefined && inPlace !== null && holdsFor(choice, inPlace, fill)) {
        fills[field.id] = fill ?? { key: choice.key, value: inPlace, state: 'filled' };
        continue;
      }
      // The case changed (e.g. Minijob → kind unclear): the old case's value is not an answer.
      const reset = mark === 'link' ? resetPreset(q, form, role, field.id) : undefined;
      if (reset?.ok === true) {
        q = reset.questionnaire;
        cleared.push(field.id);
        Reflect.deleteProperty(fills, field.id);
      }
      continue;
    }
    if (fill?.state === 'refused' && fill.key === target.key) continue;
    const value = storedValue(field, stored[target.key]);
    if (mark === 'link' && same(present ?? null, value as FieldValue)) {
      fills[field.id] = { key: target.key, value: present ?? null, state: 'filled' };
      continue;
    }
    const result = fits(target, value as FieldValue)
      ? setValue(q, form, role, field.id, value)
      : ({ ok: false, code: 'invalidValue', detail: [field.id, 'choice.unknown'] } as const);
    if (result.ok) {
      q = markPreset(result.questionnaire, role, field.id, 'link');
      const now = currentPart(q, role)?.data[field.id] ?? null;
      if (mark !== 'link' || !same(present ?? null, now)) applied.push(field.id);
      fills[field.id] = { key: target.key, value: now, state: 'filled' };
    } else {
      skipped.push({
        fieldId: field.id,
        key: target.key,
        code: result.code,
        detail: result.detail,
      });
      // The old case's value is not an answer to this case either (audit 2026-12-24).
      const reset =
        mark === 'link' && !holdsFor(target, present ?? null, fill)
          ? resetPreset(q, form, role, field.id)
          : undefined;
      if (reset?.ok === true) {
        q = reset.questionnaire;
        cleared.push(field.id);
      }
      const left = currentPart(q, role)?.data[field.id] ?? null;
      fills[field.id] = { key: target.key, value: left, state: 'refused' };
    }
  }
  return {
    ok: true,
    questionnaire: q,
    fills,
    applied,
    cleared,
    kept,
    differing,
    columnsLeft,
    skipped,
  };
}
