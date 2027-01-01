// Form definitions are data (forms/<id>/<version>.json). parseFormDefinition decodes untrusted JSON
// strictly into a typed FormDefinition (see decode.ts) and then checks every id reference inside it.
import { COMPUTE_FUNCTIONS } from './compute';
import { CONDITION_OPERATORS, forEachLeaf, leafProblem } from './conditions';
import { dateOrderRules } from './dateOrder';
import { placeholderIds } from './display';
import { triggerRoleOf } from './form';
import { hintTestProblem } from './hints';
import { isIsoDate } from './dates';
import { Decoder, MAX_ISSUES, type DecodeIssue } from './decode';
import { isPlainObject } from './jcs';
import {
  ACKNOWLEDGEMENT_KINDS,
  FIELD_TYPES,
  SIGNATURE_POLICIES,
  SIGNATURE_REQUIREMENTS,
  type CheckHint,
  type ChoiceOption,
  type CommonCase,
  type CommonCases,
  type Condition,
  type ConsistencyRule,
  type Derivation,
  type DerivationRule,
  type FieldDefinition,
  type FieldId,
  type FieldType,
  type FormDefinition,
  type FormValidity,
  type InfoBlock,
  type JointPage,
  type MasterDataCase,
  type MatchKey,
  type RoleCondition,
  type RoleDefinition,
  type RoleId,
  type SectionDefinition,
  type TablePage,
  TEXT_FORMATS,
  DEUEV_RULES,
  MASTER_DATA_END_KEY,
  MASTER_DATA_FORM_KEY,
  ROLES_LIMIT,
  TABLE_ROWS_LIMIT,
} from './model';

/** Form id, also the folder name under forms/. */
export const FORM_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
/**
 * Ids of roles, sections, fields and notices — they appear in stored data and hashes. Never a name
 * of Object.prototype (audit 2026-11-14): ids are keys of plain objects, and `parts.constructor`
 * found the inherited function, so a crafted file crashed the merge. No form uses such a name.
 */
export const ID =
  /^(?!(?:constructor|hasOwnProperty|isPrototypeOf|propertyIsEnumerable|toLocaleString|toString|valueOf)$)[a-z][a-zA-Z0-9]{0,63}$/;
/** Option ids may also be codes such as "101". */
export const OPTION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** Path of a help page below the configured address: lower-case segments, e.g. `a/b-c`. */
export const EXPLAINER_PATH = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){0,3}$/;
const ISO_DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
/** A fixed day or `today` (minDate/maxDate). */
const DATE_BOUND_SHAPE = /^(?:\d{4}-\d{2}-\d{2}|today)$/;
const MAX_CONDITION_DEPTH = 8;
import { MAX_NUMBER_DECIMALS, maxRowsOf, normalizeFieldValue } from './normalize';
import { optionsOf, REFERENCE_LISTS } from './options';

export type DefinitionResult =
  { ok: true; definition: FormDefinition } | { ok: false; issues: DecodeIssue[] };

export function parseFormDefinition(raw: unknown): DefinitionResult {
  const decoder = new Decoder();
  const definition = decodeForm(decoder, raw, '$');
  if (!definition || decoder.issues.length > 0) return { ok: false, issues: decoder.issues };
  const issues = checkFormDefinition(definition);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, definition };
}

// ---------------------------------------------------------------------------
// Decoding (shape and types)
// ---------------------------------------------------------------------------

/** Keys a form definition may have (docs/ki-anleitung-formulare.md names every one). */
export const FORM_KEYS = [
  'id',
  'version',
  'title',
  'signaturePolicy',
  'roles',
  'recipient',
  'sections',
  'infoBlocks',
  'consistencyRules',
  'matchKeys',
  'legalNotes',
  'partLinks',
  'checkHints',
  'signatureBasis',
  'validity',
  'revised',
  'limits',
  'exclusions',
  'derivations',
  'commonCases',
  'jointPages',
  'startsWith',
] as const;

/** Local wall time of the last revision, e.g. 2026-11-04T17:20. */
const REVISED = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

/** Keys of the objects inside a definition (the AI guide names every one, kiAnleitung.test.ts). */
export const CHECK_HINT_KEYS = [
  'id',
  'when',
  'test',
  'message',
  'source',
  'showWhileFilling',
] as const;
export const DERIVATION_KEYS = ['id', 'label', 'source', 'rules', 'parts'] as const;
export const DERIVATION_RULE_KEYS = [
  'value',
  'valueFrom',
  'reason',
  'when',
  'test',
  'check',
] as const;
export const COMMON_CASES_KEYS = ['cases', 'except'] as const;
export const COMMON_CASE_KEYS = ['id', 'label', 'when', 'test'] as const;
export const VALIDITY_KEYS = ['field', 'from', 'until'] as const;
export const INFO_BLOCK_KEYS = [
  'id',
  'role',
  'title',
  'text',
  'sheet',
  'asOf',
  'acknowledgement',
  'explainer',
  'showIf',
  'because',
] as const;
export const JOINT_PAGE_KEYS = ['id', 'title', 'help', 'fields'] as const;
export const PAGE_KEYS = ['id', 'question', 'help', 'columns'] as const;
export const MASTER_DATA_CASE_KEYS = ['key', 'label', 'when', 'options'] as const;
export const QUICK_ANSWER_KEYS = ['label', 'value'] as const;
export const FROM_ROLE_KEYS = ['role', 'field', 'changeable', 'map', 'onlyTaken'] as const;
export const OPTION_KEYS = ['id', 'label', 'showIf', 'exclusive'] as const;

export const ROLE_KEYS = [
  'id',
  'label',
  'stationHeading',
  'confirmationText',
  'signature',
  'requiredIf',
  'because',
  'signerNameField',
  'prefills',
] as const;

function decodeForm(d: Decoder, raw: unknown, path: string): FormDefinition | undefined {
  const o = d.object(raw, path, FORM_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, FORM_ID);
  const version = d.string(o.version, `${path}.version`, SEMVER);
  const title = d.string(o.title, `${path}.title`);
  const signaturePolicy = d.literal(
    o.signaturePolicy,
    `${path}.signaturePolicy`,
    SIGNATURE_POLICIES,
  );
  const roles = d.array(o.roles, `${path}.roles`, (v, p) => decodeRole(d, v, p), 1);
  if (roles && roles.length > ROLES_LIMIT) {
    d.report(`${path}.roles`, `at most ${ROLES_LIMIT} roles`);
  }
  const recipientObject = d.object(o.recipient, `${path}.recipient`, ['label']);
  const recipientLabel =
    recipientObject && d.string(recipientObject.label, `${path}.recipient.label`);
  const sections = d.array(o.sections, `${path}.sections`, (v, p) => decodeSection(d, v, p), 1);
  const infoBlocks = d.array(o.infoBlocks, `${path}.infoBlocks`, (v, p) =>
    decodeInfoBlock(d, v, p),
  );
  const consistencyRules = d.array(o.consistencyRules, `${path}.consistencyRules`, (v, p) =>
    decodeConsistencyRule(d, v, p),
  );
  const matchKeys = d.array(o.matchKeys, `${path}.matchKeys`, (v, p) => decodeMatchKey(d, v, p));
  const legalNotes = d.array(o.legalNotes, `${path}.legalNotes`, (v, p) => d.string(v, p));
  const partLinks =
    o.partLinks === undefined
      ? undefined
      : d.array(o.partLinks, `${path}.partLinks`, (v, p) => decodeRolePair(d, v, p), 1);
  const signatureBasis =
    o.signatureBasis === undefined
      ? undefined
      : d.string(o.signatureBasis, `${path}.signatureBasis`);
  const checkHints =
    o.checkHints === undefined
      ? undefined
      : d.array(o.checkHints, `${path}.checkHints`, (v, p) => decodeCheckHint(d, v, p), 1);
  const validity =
    o.validity === undefined ? undefined : decodeValidity(d, o.validity, `${path}.validity`);
  const revised =
    o.revised === undefined ? undefined : d.string(o.revised, `${path}.revised`, REVISED);
  if (revised !== undefined && !isIsoDate(revised.slice(0, 10))) {
    d.report(`${path}.revised`, 'not a calendar day');
  }
  const exclusions =
    o.exclusions === undefined
      ? undefined
      : d.array(o.exclusions, `${path}.exclusions`, (v, p) => decodeCheckHint(d, v, p), 1);
  const derivations =
    o.derivations === undefined
      ? undefined
      : d.array(o.derivations, `${path}.derivations`, (v, p) => decodeDerivation(d, v, p), 1);
  const commonCases =
    o.commonCases === undefined
      ? undefined
      : decodeCommonCases(d, o.commonCases, `${path}.commonCases`);
  const jointPages =
    o.jointPages === undefined
      ? undefined
      : d.array(o.jointPages, `${path}.jointPages`, (v, p) => decodeJointPage(d, v, p), 1);
  const startsWith =
    o.startsWith === undefined ? undefined : d.string(o.startsWith, `${path}.startsWith`, ID);
  const limits =
    o.limits === undefined
      ? undefined
      : d.array(o.limits, `${path}.limits`, (v, p) => d.string(v, p), 1);
  if (
    id === undefined ||
    version === undefined ||
    title === undefined ||
    signaturePolicy === undefined ||
    roles === undefined ||
    recipientLabel === undefined ||
    sections === undefined ||
    infoBlocks === undefined ||
    consistencyRules === undefined ||
    matchKeys === undefined ||
    legalNotes === undefined
  ) {
    return undefined;
  }
  return {
    id,
    version,
    title,
    signaturePolicy,
    roles,
    recipient: { label: recipientLabel },
    sections,
    infoBlocks,
    consistencyRules,
    matchKeys,
    legalNotes,
    ...(partLinks === undefined ? {} : { partLinks }),
    ...(checkHints === undefined ? {} : { checkHints }),
    ...(signatureBasis === undefined ? {} : { signatureBasis }),
    ...(validity === undefined ? {} : { validity }),
    ...(revised === undefined ? {} : { revised }),
    ...(limits === undefined ? {} : { limits }),
    ...(exclusions === undefined ? {} : { exclusions }),
    ...(derivations === undefined ? {} : { derivations }),
    ...(commonCases === undefined ? {} : { commonCases }),
    ...(jointPages === undefined ? {} : { jointPages }),
    ...(startsWith === undefined ? {} : { startsWith }),
  };
}

function decodeJointPage(d: Decoder, raw: unknown, path: string): JointPage | undefined {
  const o = d.object(raw, path, JOINT_PAGE_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, ID);
  const title = d.string(o.title, `${path}.title`);
  const help = o.help === undefined ? undefined : d.string(o.help, `${path}.help`);
  const fields = d.array(o.fields, `${path}.fields`, (v, p) => d.string(v, p, ID), 2);
  if (id === undefined || title === undefined || fields === undefined) return undefined;
  return { id, title, ...(help === undefined ? {} : { help }), fields };
}

function decodeHintTest(d: Decoder, raw: unknown, path: string): CheckHint['test'] {
  const t = d.object(raw, path, ['fn', 'args']);
  const fn = t && d.string(t.fn, `${path}.fn`, ID);
  const args = t && d.array(t.args, `${path}.args`, (v, p) => d.string(v, p, ID), 1);
  return fn !== undefined && args !== undefined ? { fn, args } : undefined;
}

function decodeCheckHint(d: Decoder, raw: unknown, path: string): CheckHint | undefined {
  const o = d.object(raw, path, CHECK_HINT_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, ID);
  const when = o.when === undefined ? undefined : decodeCondition(d, o.when, `${path}.when`, 0);
  const test = o.test === undefined ? undefined : decodeHintTest(d, o.test, `${path}.test`);
  const message = d.string(o.message, `${path}.message`);
  const source = o.source === undefined ? undefined : d.string(o.source, `${path}.source`);
  const showWhileFilling =
    o.showWhileFilling === undefined
      ? undefined
      : d.boolean(o.showWhileFilling, `${path}.showWhileFilling`);
  if (id === undefined || message === undefined) return undefined;
  return {
    id,
    ...(when === undefined ? {} : { when }),
    ...(test === undefined ? {} : { test }),
    message,
    ...(source === undefined ? {} : { source }),
    ...(showWhileFilling === undefined ? {} : { showWhileFilling }),
  };
}

function decodeDerivation(d: Decoder, raw: unknown, path: string): Derivation | undefined {
  const o = d.object(raw, path, DERIVATION_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, ID);
  const label = d.string(o.label, `${path}.label`);
  const source = o.source === undefined ? undefined : d.string(o.source, `${path}.source`);
  const rules =
    o.rules === undefined
      ? undefined
      : d.array(o.rules, `${path}.rules`, (v, p) => decodeDerivationRule(d, v, p), 1);
  const parts =
    o.parts === undefined
      ? undefined
      : d.array(o.parts, `${path}.parts`, (v, p) => d.string(v, p, ID), 2);
  if (id === undefined || label === undefined) return undefined;
  return {
    id,
    label,
    ...(source === undefined ? {} : { source }),
    ...(rules === undefined ? {} : { rules }),
    ...(parts === undefined ? {} : { parts }),
  };
}

function decodeDerivationRule(d: Decoder, raw: unknown, path: string): DerivationRule | undefined {
  const r = d.object(raw, path, DERIVATION_RULE_KEYS);
  if (!r) return undefined;
  const value = r.value === undefined ? undefined : d.string(r.value, `${path}.value`);
  const valueFrom =
    r.valueFrom === undefined ? undefined : d.string(r.valueFrom, `${path}.valueFrom`, ID);
  const reason = d.string(r.reason, `${path}.reason`);
  const when = r.when === undefined ? undefined : decodeCondition(d, r.when, `${path}.when`, 0);
  const test = r.test === undefined ? undefined : decodeHintTest(d, r.test, `${path}.test`);
  const check = r.check === undefined ? undefined : d.boolean(r.check, `${path}.check`);
  if (reason === undefined) return undefined;
  return {
    ...(value === undefined ? {} : { value }),
    ...(valueFrom === undefined ? {} : { valueFrom }),
    reason,
    ...(when === undefined ? {} : { when }),
    ...(test === undefined ? {} : { test }),
    ...(check === undefined ? {} : { check }),
  };
}

function decodeCommonCases(d: Decoder, raw: unknown, path: string): CommonCases | undefined {
  const o = d.object(raw, path, COMMON_CASES_KEYS);
  if (!o) return undefined;
  const list = (key: 'cases' | 'except') =>
    d.array(o[key], `${path}.${key}`, (v, p) => decodeCommonCase(d, v, p), 1);
  const cases = list('cases');
  const except = o.except === undefined ? undefined : list('except');
  if (cases === undefined) return undefined;
  return { cases, ...(except === undefined ? {} : { except }) };
}

function decodeCommonCase(d: Decoder, raw: unknown, path: string): CommonCase | undefined {
  const o = d.object(raw, path, COMMON_CASE_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, ID);
  const label = d.string(o.label, `${path}.label`);
  const when = o.when === undefined ? undefined : decodeCondition(d, o.when, `${path}.when`, 0);
  const test = o.test === undefined ? undefined : decodeHintTest(d, o.test, `${path}.test`);
  if (id === undefined || label === undefined) return undefined;
  return {
    id,
    label,
    ...(when === undefined ? {} : { when }),
    ...(test === undefined ? {} : { test }),
  };
}

function decodeValidity(d: Decoder, raw: unknown, path: string): FormValidity | undefined {
  const o = d.object(raw, path, VALIDITY_KEYS);
  if (!o) return undefined;
  const field = d.string(o.field, `${path}.field`, ID);
  const from = d.string(o.from, `${path}.from`, ISO_DATE_SHAPE);
  const until =
    o.until === undefined ? undefined : d.string(o.until, `${path}.until`, ISO_DATE_SHAPE);
  if (field === undefined || from === undefined) return undefined;
  return { field, from, ...(until === undefined ? {} : { until }) };
}

function decodeRolePair(d: Decoder, raw: unknown, path: string): [string, string] | undefined {
  const ids = d.array(raw, path, (v, p) => d.string(v, p, ID), 2);
  if (!ids) return undefined;
  const [first, second, ...rest] = ids;
  if (first === undefined || second === undefined || rest.length > 0) {
    return d.report(path, 'needs exactly 2 role ids');
  }
  return [first, second];
}

function decodeRole(d: Decoder, raw: unknown, path: string): RoleDefinition | undefined {
  const o = d.object(raw, path, ROLE_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, ID);
  const label = d.string(o.label, `${path}.label`);
  const stationHeading = d.string(o.stationHeading, `${path}.stationHeading`);
  const confirmationText = d.string(o.confirmationText, `${path}.confirmationText`);
  const signature = d.literal(o.signature, `${path}.signature`, SIGNATURE_REQUIREMENTS);
  const requiredIf =
    o.requiredIf === undefined
      ? undefined
      : decodeRoleCondition(d, o.requiredIf, `${path}.requiredIf`);
  const roleBecause = o.because === undefined ? undefined : d.string(o.because, `${path}.because`);
  const signerNameField =
    o.signerNameField === undefined
      ? undefined
      : d.string(o.signerNameField, `${path}.signerNameField`, ID);
  const prefills = o.prefills === undefined ? undefined : d.boolean(o.prefills, `${path}.prefills`);
  if (
    id === undefined ||
    label === undefined ||
    stationHeading === undefined ||
    confirmationText === undefined ||
    signature === undefined
  ) {
    return undefined;
  }
  return {
    id,
    label,
    stationHeading,
    confirmationText,
    signature,
    ...(requiredIf === undefined ? {} : { requiredIf }),
    ...(roleBecause === undefined ? {} : { because: roleBecause }),
    ...(signerNameField === undefined ? {} : { signerNameField }),
    ...(prefills === undefined ? {} : { prefills }),
  };
}

function decodeRoleCondition(d: Decoder, raw: unknown, path: string): RoleCondition | undefined {
  const kind = typeof raw === 'object' && raw !== null && 'kind' in raw ? raw.kind : undefined;
  if (kind === 'answer') {
    const o = d.object(raw, path, ['kind', 'when']);
    if (!o) return undefined;
    const when = decodeCondition(d, o.when, `${path}.when`, 0);
    return when === undefined ? undefined : { kind: 'answer', when };
  }
  const o = d.object(raw, path, ['kind', 'birthDateField']);
  if (!o) return undefined;
  const literal = d.literal(o.kind, `${path}.kind`, ['minorOnSigning', 'answer'] as const);
  const birthDateField = d.string(o.birthDateField, `${path}.birthDateField`, ID);
  if (literal !== 'minorOnSigning' || birthDateField === undefined) return undefined;
  return { kind: literal, birthDateField };
}

function decodeSection(d: Decoder, raw: unknown, path: string): SectionDefinition | undefined {
  const o = d.object(raw, path, ['id', 'title', 'fields']);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, ID);
  const title = d.string(o.title, `${path}.title`);
  const fields = d.array(o.fields, `${path}.fields`, (v, p) => decodeField(d, v, p), 1);
  if (id === undefined || title === undefined || fields === undefined) return undefined;
  return { id, title, fields };
}

export const FIELD_KEYS = [
  'id',
  'role',
  'type',
  'label',
  'question',
  'help',
  'explainer',
  'required',
  'requiredIf',
  'purpose',
  'voluntary',
  'multiline',
  'options',
  'optionsFrom',
  'suggestionsFrom',
  'showIf',
  'columns',
  'computed',
  'initial',
  'masterData',
  'masterDataCases',
  'rowLabel',
  'personal',
  'handout',
  'carryOver',
  'carryRowsIf',
  'quickAnswers',
  'suggestedText',
  'textFormat',
  'maxLength',
  'maxRows',
  'deuevRule',
  'unit',
  'decimals',
  'signed',
  'min',
  'max',
  'step',
  'warnAbove',
  'minDate',
  'maxDate',
  'notBefore',
  'notAfter',
  'because',
  'fromRole',
  'monthFrom',
  'supplements',
  'rowTitle',
  'pages',
  'carryFrom',
] as const;

function decodePage(d: Decoder, raw: unknown, path: string): TablePage | undefined {
  const o = d.object(raw, path, PAGE_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, ID);
  const question = d.string(o.question, `${path}.question`);
  const help = o.help === undefined ? undefined : d.string(o.help, `${path}.help`);
  const columns = d.array(o.columns, `${path}.columns`, (v, p) => d.string(v, p, ID), 1);
  if (id === undefined || question === undefined || columns === undefined) return undefined;
  return { id, question, ...(help === undefined ? {} : { help }), columns };
}

function decodeMasterDataCase(d: Decoder, raw: unknown, path: string): MasterDataCase | undefined {
  const o = d.object(raw, path, MASTER_DATA_CASE_KEYS);
  if (!o) return undefined;
  const key = d.string(o.key, `${path}.key`, ID);
  const label = d.string(o.label, `${path}.label`);
  const when = decodeCondition(d, o.when, `${path}.when`, 0);
  const options =
    o.options === undefined
      ? undefined
      : d.array(o.options, `${path}.options`, (v, p) => d.string(v, p, OPTION_ID), 1);
  if (key === undefined || label === undefined || when === undefined) return undefined;
  return { key, label, when, ...(options === undefined ? {} : { options }) };
}

function decodeField(d: Decoder, raw: unknown, path: string): FieldDefinition | undefined {
  const o = d.object(raw, path, FIELD_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, ID);
  const role = d.string(o.role, `${path}.role`, ID);
  const type = d.literal(o.type, `${path}.type`, FIELD_TYPES);
  const label = d.string(o.label, `${path}.label`);
  const question = o.question === undefined ? undefined : d.string(o.question, `${path}.question`);
  const help = o.help === undefined ? undefined : d.string(o.help, `${path}.help`);
  const explainer =
    o.explainer === undefined
      ? undefined
      : d.string(o.explainer, `${path}.explainer`, EXPLAINER_PATH);
  const required = d.boolean(o.required, `${path}.required`);
  const requiredIf =
    o.requiredIf === undefined
      ? undefined
      : decodeCondition(d, o.requiredIf, `${path}.requiredIf`, 0);
  const purpose = d.string(o.purpose, `${path}.purpose`);
  const voluntary =
    o.voluntary === undefined ? undefined : d.boolean(o.voluntary, `${path}.voluntary`);
  const multiline =
    o.multiline === undefined ? undefined : d.boolean(o.multiline, `${path}.multiline`);
  const options =
    o.options === undefined
      ? undefined
      : d.array(o.options, `${path}.options`, (v, p) => decodeOption(d, v, p), 1);
  const optionsFrom =
    o.optionsFrom === undefined ? undefined : d.string(o.optionsFrom, `${path}.optionsFrom`, ID);
  const suggestionsFrom =
    o.suggestionsFrom === undefined
      ? undefined
      : d.string(o.suggestionsFrom, `${path}.suggestionsFrom`, ID);
  const showIf =
    o.showIf === undefined ? undefined : decodeCondition(d, o.showIf, `${path}.showIf`, 0);
  const columns =
    o.columns === undefined
      ? undefined
      : d.array(o.columns, `${path}.columns`, (v, p) => decodeField(d, v, p), 1);
  const computed =
    o.computed === undefined ? undefined : decodeComputed(d, o.computed, `${path}.computed`);
  const initial =
    o.initial === undefined || typeof o.initial === 'boolean'
      ? o.initial
      : d.string(o.initial, `${path}.initial`, OPTION_ID);
  const masterData =
    o.masterData === undefined ? undefined : d.string(o.masterData, `${path}.masterData`, ID);
  const masterDataCases =
    o.masterDataCases === undefined
      ? undefined
      : d.array(
          o.masterDataCases,
          `${path}.masterDataCases`,
          (v, p) => decodeMasterDataCase(d, v, p),
          1,
        );
  const rowLabel = o.rowLabel === undefined ? undefined : d.string(o.rowLabel, `${path}.rowLabel`);
  const personal =
    o.personal === undefined
      ? undefined
      : o.personal === true
        ? o.personal
        : d.report(`${path}.personal`, 'expected true');
  const handout = o.handout === undefined ? undefined : d.string(o.handout, `${path}.handout`, ID);
  const carryOver =
    o.carryOver === undefined
      ? undefined
      : o.carryOver === false || o.carryOver === 'nextMonth'
        ? o.carryOver
        : d.report(`${path}.carryOver`, 'expected false or "nextMonth"');
  const carryRowsIf =
    o.carryRowsIf === undefined
      ? undefined
      : decodeCondition(d, o.carryRowsIf, `${path}.carryRowsIf`, 0);
  const quickAnswers =
    o.quickAnswers === undefined
      ? undefined
      : d.array(
          o.quickAnswers,
          `${path}.quickAnswers`,
          (v, p) => {
            const q = d.object(v, p, QUICK_ANSWER_KEYS);
            const label = q && d.string(q.label, `${p}.label`);
            const value = q?.value === null ? null : q && d.string(q.value, `${p}.value`);
            return label === undefined || value === undefined ? undefined : { label, value };
          },
          1,
        );
  const suggestedText =
    o.suggestedText === undefined
      ? undefined
      : typeof o.suggestedText === 'string'
        ? d.string(o.suggestedText, `${path}.suggestedText`)
        : d.array(o.suggestedText, `${path}.suggestedText`, (v, p) => d.string(v, p), 1);
  const textFormat =
    o.textFormat === undefined
      ? undefined
      : d.literal(o.textFormat, `${path}.textFormat`, TEXT_FORMATS);
  const maxLength =
    o.maxLength === undefined ? undefined : d.integer(o.maxLength, `${path}.maxLength`, 1);
  const maxRows = o.maxRows === undefined ? undefined : d.integer(o.maxRows, `${path}.maxRows`, 1);
  const deuevRule =
    o.deuevRule === undefined
      ? undefined
      : d.literal(o.deuevRule, `${path}.deuevRule`, DEUEV_RULES);
  const unit = o.unit === undefined ? undefined : d.string(o.unit, `${path}.unit`);
  const decimals = o.decimals === undefined ? undefined : d.integer(o.decimals, `${path}.decimals`);
  const signed = o.signed === undefined ? undefined : d.boolean(o.signed, `${path}.signed`);
  const [min, max, step, warnAbove] = (['min', 'max', 'step', 'warnAbove'] as const).map((key) =>
    o[key] === undefined ? undefined : decodeNumber(d, o[key], `${path}.${key}`),
  );
  const [minDate, maxDate] = (['minDate', 'maxDate'] as const).map((key) =>
    o[key] === undefined ? undefined : d.string(o[key], `${path}.${key}`, DATE_BOUND_SHAPE),
  );
  const [notBefore, notAfter] = (['notBefore', 'notAfter'] as const).map((key) =>
    o[key] === undefined ? undefined : d.string(o[key], `${path}.${key}`, ID),
  );
  const because = o.because === undefined ? undefined : d.string(o.because, `${path}.because`);
  const fromRole = o.fromRole === undefined ? undefined : decodeFromRole(d, o.fromRole, path);
  const monthFrom =
    o.monthFrom === undefined ? undefined : d.string(o.monthFrom, `${path}.monthFrom`, ID);
  const supplements =
    o.supplements === undefined ? undefined : d.string(o.supplements, `${path}.supplements`, ID);
  const carryFrom =
    o.carryFrom === undefined ? undefined : d.string(o.carryFrom, `${path}.carryFrom`, ID);
  const rowTitle =
    o.rowTitle === undefined
      ? undefined
      : d.array(o.rowTitle, `${path}.rowTitle`, (v, p) => d.string(v, p, ID), 1);
  const pages =
    o.pages === undefined
      ? undefined
      : d.array(o.pages, `${path}.pages`, (v, p) => decodePage(d, v, p), 1);
  if (
    id === undefined ||
    role === undefined ||
    type === undefined ||
    label === undefined ||
    required === undefined ||
    purpose === undefined
  ) {
    return undefined;
  }
  return {
    id,
    role,
    type,
    label,
    ...(question === undefined ? {} : { question }),
    ...(help === undefined ? {} : { help }),
    ...(explainer === undefined ? {} : { explainer }),
    required,
    ...(requiredIf === undefined ? {} : { requiredIf }),
    purpose,
    ...(voluntary === undefined ? {} : { voluntary }),
    ...(multiline === undefined ? {} : { multiline }),
    ...(options === undefined ? {} : { options }),
    ...(optionsFrom === undefined ? {} : { optionsFrom }),
    ...(suggestionsFrom === undefined ? {} : { suggestionsFrom }),
    ...(showIf === undefined ? {} : { showIf }),
    ...(columns === undefined ? {} : { columns }),
    ...(computed === undefined ? {} : { computed }),
    ...(initial === undefined ? {} : { initial }),
    ...(masterData === undefined ? {} : { masterData }),
    ...(masterDataCases === undefined ? {} : { masterDataCases }),
    ...(rowLabel === undefined ? {} : { rowLabel }),
    ...(personal === undefined ? {} : { personal }),
    ...(handout === undefined ? {} : { handout }),
    ...(carryOver === undefined ? {} : { carryOver }),
    ...(carryRowsIf === undefined ? {} : { carryRowsIf }),
    ...(quickAnswers === undefined ? {} : { quickAnswers }),
    ...(suggestedText === undefined ? {} : { suggestedText }),
    ...(textFormat === undefined ? {} : { textFormat }),
    ...(maxLength === undefined ? {} : { maxLength }),
    ...(maxRows === undefined ? {} : { maxRows }),
    ...(deuevRule === undefined ? {} : { deuevRule }),
    ...(unit === undefined ? {} : { unit }),
    ...(decimals === undefined ? {} : { decimals }),
    ...(signed === undefined ? {} : { signed }),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    ...(step === undefined ? {} : { step }),
    ...(warnAbove === undefined ? {} : { warnAbove }),
    ...(minDate === undefined ? {} : { minDate }),
    ...(maxDate === undefined ? {} : { maxDate }),
    ...(notBefore === undefined ? {} : { notBefore }),
    ...(notAfter === undefined ? {} : { notAfter }),
    ...(because === undefined ? {} : { because }),
    ...(fromRole === undefined ? {} : { fromRole }),
    ...(monthFrom === undefined ? {} : { monthFrom }),
    ...(supplements === undefined ? {} : { supplements }),
    ...(rowTitle === undefined ? {} : { rowTitle }),
    ...(pages === undefined ? {} : { pages }),
    ...(carryFrom === undefined ? {} : { carryFrom }),
  };
}

/** A finite JSON number (bounds of number fields). */
function decodeNumber(d: Decoder, value: unknown, path: string): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return d.report(path, 'expected a number');
}

function decodeFromRole(
  d: Decoder,
  raw: unknown,
  fieldPath: string,
): FieldDefinition['fromRole'] | undefined {
  const path = `${fieldPath}.fromRole`;
  const o = d.object(raw, path, FROM_ROLE_KEYS);
  if (!o) return undefined;
  const role = d.string(o.role, `${path}.role`, ID);
  const field = d.string(o.field, `${path}.field`, ID);
  const changeable =
    o.changeable === undefined ? undefined : d.boolean(o.changeable, `${path}.changeable`);
  const map = o.map === undefined ? undefined : decodeOptionMap(d, o.map, `${path}.map`);
  const onlyTaken =
    o.onlyTaken === undefined ? undefined : d.boolean(o.onlyTaken, `${path}.onlyTaken`);
  if (role === undefined || field === undefined) return undefined;
  return {
    role,
    field,
    ...(onlyTaken === undefined ? {} : { onlyTaken }),
    ...(changeable === undefined ? {} : { changeable }),
    ...(map === undefined ? {} : { map }),
  };
}

/** `fromRole.map`: the other field's option id → an own option id. */
function decodeOptionMap(
  d: Decoder,
  raw: unknown,
  path: string,
): Record<string, string> | undefined {
  if (!isPlainObject(raw)) {
    d.report(path, 'must be an object');
    return undefined;
  }
  const map: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!OPTION_ID.test(key)) d.report(`${path}.${key}`, 'not an option id');
    const target = d.string(value, `${path}.${key}`, OPTION_ID);
    if (target !== undefined) map[key] = target;
  }
  return map;
}

function decodeOption(d: Decoder, raw: unknown, path: string): ChoiceOption | undefined {
  const o = d.object(raw, path, OPTION_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, OPTION_ID);
  const label = d.string(o.label, `${path}.label`);
  const showIf =
    o.showIf === undefined ? undefined : decodeCondition(d, o.showIf, `${path}.showIf`, 0);
  const exclusive =
    o.exclusive === undefined ? undefined : d.boolean(o.exclusive, `${path}.exclusive`);
  if (id === undefined || label === undefined) return undefined;
  return {
    id,
    label,
    ...(showIf === undefined ? {} : { showIf }),
    ...(exclusive === undefined ? {} : { exclusive }),
  };
}

export function decodeCondition(
  d: Decoder,
  raw: unknown,
  path: string,
  depth: number,
): Condition | undefined {
  if (depth >= MAX_CONDITION_DEPTH) return d.report(path, 'condition nested too deeply');
  if (isPlainObject(raw) && ('all' in raw || 'any' in raw)) {
    const key = 'all' in raw ? 'all' : 'any';
    const o = d.object(raw, path, [key]);
    const items =
      o && d.array(o[key], `${path}.${key}`, (v, p) => decodeCondition(d, v, p, depth + 1), 1);
    if (!items) return undefined;
    return key === 'all' ? { all: items } : { any: items };
  }
  if (isPlainObject(raw) && 'not' in raw) {
    const o = d.object(raw, path, ['not']);
    const inner = o && decodeCondition(d, o.not, `${path}.not`, depth + 1);
    return inner === undefined ? undefined : { not: inner };
  }
  const o = d.object(raw, path, ['field', ...CONDITION_OPERATORS]);
  if (!o) return undefined;
  const field = d.string(o.field, `${path}.field`, ID);
  const operators = CONDITION_OPERATORS.filter((operator) => operator in o);
  if (operators.length !== 1) {
    return d.report(path, `needs exactly one of: ${CONDITION_OPERATORS.join(', ')}`);
  }
  switch (operators[0]) {
    case 'equals': {
      const equals =
        typeof o.equals === 'boolean' ? o.equals : d.string(o.equals, `${path}.equals`, OPTION_ID);
      return field === undefined || equals === undefined ? undefined : { field, equals };
    }
    case 'in': {
      const values = d.array(o.in, `${path}.in`, (v, p) => d.string(v, p, OPTION_ID), 1);
      return field === undefined || values === undefined ? undefined : { field, in: values };
    }
    case 'contains': {
      const contains = d.string(o.contains, `${path}.contains`, OPTION_ID);
      return field === undefined || contains === undefined ? undefined : { field, contains };
    }
    case 'startsWith': {
      const startsWith = d.string(o.startsWith, `${path}.startsWith`);
      return field === undefined || startsWith === undefined ? undefined : { field, startsWith };
    }
    case 'onOrBefore': {
      const onOrBefore = d.string(o.onOrBefore, `${path}.onOrBefore`, ISO_DATE_SHAPE);
      return field === undefined || onOrBefore === undefined ? undefined : { field, onOrBefore };
    }
    case 'greaterThan': {
      const greaterThan = d.string(o.greaterThan, `${path}.greaterThan`);
      return field === undefined || greaterThan === undefined ? undefined : { field, greaterThan };
    }
    case 'inSet': {
      const inSet = d.string(o.inSet, `${path}.inSet`, ID);
      return field === undefined || inSet === undefined ? undefined : { field, inSet };
    }
    default: {
      const answered = d.boolean(o.answered, `${path}.answered`);
      return field === undefined || answered === undefined ? undefined : { field, answered };
    }
  }
}

function decodeComputed(
  d: Decoder,
  raw: unknown,
  path: string,
): FieldDefinition['computed'] | undefined {
  const o = d.object(raw, path, ['fn', 'args']);
  if (!o) return undefined;
  const fn = d.string(o.fn, `${path}.fn`, ID);
  const args = d.array(o.args, `${path}.args`, (v, p) => d.string(v, p, ID));
  if (fn === undefined || args === undefined) return undefined;
  return { fn, args };
}

function decodeInfoBlock(d: Decoder, raw: unknown, path: string): InfoBlock | undefined {
  const o = d.object(raw, path, INFO_BLOCK_KEYS);
  if (!o) return undefined;
  const id = d.string(o.id, `${path}.id`, ID);
  const role = d.string(o.role, `${path}.role`, ID);
  const title = d.string(o.title, `${path}.title`);
  const text = d.string(o.text, `${path}.text`);
  const asOf = d.string(o.asOf, `${path}.asOf`, ISO_DATE_SHAPE);
  const acknowledgement = d.literal(
    o.acknowledgement,
    `${path}.acknowledgement`,
    ACKNOWLEDGEMENT_KINDS,
  );
  if (
    id === undefined ||
    role === undefined ||
    title === undefined ||
    text === undefined ||
    asOf === undefined ||
    acknowledgement === undefined
  ) {
    return undefined;
  }
  const explainer =
    o.explainer === undefined
      ? undefined
      : d.string(o.explainer, `${path}.explainer`, EXPLAINER_PATH);
  const showIf =
    o.showIf === undefined ? undefined : decodeCondition(d, o.showIf, `${path}.showIf`, 0);
  const because = o.because === undefined ? undefined : d.string(o.because, `${path}.because`);
  const sheet = o.sheet === undefined ? undefined : d.string(o.sheet, `${path}.sheet`);
  return {
    id,
    role,
    title,
    text,
    ...(sheet === undefined ? {} : { sheet }),
    asOf,
    acknowledgement,
    ...(explainer === undefined ? {} : { explainer }),
    ...(showIf === undefined ? {} : { showIf }),
    ...(because === undefined ? {} : { because }),
  };
}

function decodeConsistencyRule(
  d: Decoder,
  raw: unknown,
  path: string,
): ConsistencyRule | undefined {
  const o = d.object(raw, path, ['kind', 'fields', 'message']);
  if (!o) return undefined;
  const kind = d.literal(o.kind, `${path}.kind`, ['equal'] as const);
  const fields = d.array(o.fields, `${path}.fields`, (v, p) => d.string(v, p, ID), 2);
  const message = d.string(o.message, `${path}.message`);
  if (kind === undefined || fields === undefined || message === undefined) return undefined;
  const [first, second, ...rest] = fields;
  if (first === undefined || second === undefined || rest.length > 0) {
    return d.report(`${path}.fields`, 'needs exactly 2 field ids');
  }
  return { kind, fields: [first, second], message };
}

function decodeMatchKey(d: Decoder, raw: unknown, path: string): MatchKey | undefined {
  const o = d.object(raw, path, ['label', 'fields']);
  if (!o) return undefined;
  const label = d.string(o.label, `${path}.label`);
  const fields = d.record(o.fields, `${path}.fields`, ID, (v, p) => d.string(v, p, ID));
  if (label === undefined || fields === undefined) return undefined;
  return { label, fields };
}

// ---------------------------------------------------------------------------
// Reference checks (ids between roles, fields, notices and rules)
// ---------------------------------------------------------------------------

interface FieldEntry {
  field: FieldDefinition;
  path: string;
  isColumn: boolean;
}

interface CheckContext {
  definition: FormDefinition;
  roleIds: ReadonlySet<string>;
  fields: ReadonlyMap<string, FieldEntry>;
  report(path: string, message: string): void;
}

type DefinitionRule = (context: CheckContext) => void;

/**
 * Reference checks on an already decoded definition; an empty list means the definition is sound, a
 * full one (`MAX_ISSUES`) may be cut off.
 */
export function checkFormDefinition(definition: FormDefinition): DecodeIssue[] {
  const issues: DecodeIssue[] = [];
  const report = (path: string, message: string) => {
    if (issues.length < MAX_ISSUES) issues.push({ path, message });
  };
  sizes(definition, report);
  // The rules below look through a form many times over; one beyond all measure is not read further.
  if (issues.length > 0) return issues;
  const fields = collectFields(definition, report);
  const context: CheckContext = {
    definition,
    roleIds: new Set(definition.roles.map((role) => role.id)),
    fields,
    report,
  };
  for (const rule of DEFINITION_RULES) rule(context);
  return issues;
}

/**
 * How much a form may hold (audit 2026-12-25): a file brings its own definition, and a page of
 * thousands of columns, options or fields stands still. Several times what the largest published
 * form needs (250 fields, 10 columns, 25 options, 760 rules); raise one here when a real form comes near.
 */
export const DEFINITION_LIMITS = {
  fields: 1_000,
  /** Columns of one table. */
  columns: 40,
  /** Answers or quick answers of one field; longer lists are reference lists of the app. */
  options: 2_000,
  /** Check hints, exclusions, the rules of all proposals and what joined ones are made of: most pages run them. */
  rules: 2_000,
  /** The Kanzlei compares them between every two questionnaires (audit 2026-12-26); the forms have 1 or 2. */
  matchKeys: 100,
  /** What the proposals may say in all (`proposalText`); the largest form has 200,000. */
  proposalText: 1_000_000,
  /** Placeholders in one text: each brings an answer along. */
  placeholders: 10,
  /** Characters of a label: it comes again with every version, answer and message that names it. */
  label: 1_000,
  /** The definition of a table's columns as JSON, once per row the table takes. */
  tableText: 1_000_000,
} as const;

function sizes(definition: FormDefinition, report: (path: string, message: string) => void): void {
  const atMost = (path: string, count: number, limit: number, what: string) => {
    if (count > limit) report(path, `${count} ${what}, at most ${limit}`);
  };
  const all = definition.sections.reduce((sum, section) => sum + section.fields.length, 0);
  atMost('$.sections', all, DEFINITION_LIMITS.fields, 'fields');
  const { checkHints = [], exclusions = [], derivations = [] } = definition;
  const rules = derivations.reduce(
    (sum, one) => sum + (one.rules?.length ?? 0) + (one.parts ? 1 + one.parts.length : 0),
    checkHints.length + exclusions.length,
  );
  atMost('$.derivations', rules, DEFINITION_LIMITS.rules, 'hints, exclusions and rules');
  atMost('$.matchKeys', definition.matchKeys.length, DEFINITION_LIMITS.matchKeys, 'match keys');
  const said = proposalText(definition);
  atMost('$.derivations', said, DEFINITION_LIMITS.proposalText, 'characters in all proposals');
  const named = (path: string, { label }: { label: string }) =>
    atMost(path, label.length, DEFINITION_LIMITS.label, 'characters in a label');
  definition.roles.forEach((role, r) => named(`$.roles[${r}].label`, role));
  definition.matchKeys.forEach((key, k) => named(`$.matchKeys[${k}].label`, key));
  definition.sections.forEach((section, s) => {
    section.fields.forEach((field, f) => {
      const path = `$.sections[${s}].fields[${f}]`;
      const columns = field.columns ?? [];
      atMost(`${path}.columns`, columns.length, DEFINITION_LIMITS.columns, 'columns');
      if (columns.length > 0) {
        const text = JSON.stringify(columns).length * maxRowsOf(field);
        atMost(`${path}.columns`, text, DEFINITION_LIMITS.tableText, 'characters in all rows');
      }
      for (const one of [field, ...columns]) {
        for (const label of [one, ...(one.options ?? [])]) named(`${path}.label`, label);
        for (const key of ['options', 'quickAnswers'] as const) {
          atMost(`${path}.${key}`, one[key]?.length ?? 0, DEFINITION_LIMITS.options, 'answers');
        }
      }
      for (const text of [field.question, field.help, ...[field.suggestedText ?? []].flat()]) {
        const count = placeholderIds(text ?? '').length;
        atMost(path, count, DEFINITION_LIMITS.placeholders, 'placeholders in one text');
      }
    });
  });
}

/**
 * The longest text the proposals can have together: a joined one repeats the reasons of its parts, and
 * each names the exclusions that hold or the roles still missing. A part stands only inside the
 * joined one (audit 2026-12-25).
 */
function proposalText({ roles, exclusions = [], derivations = [] }: FormDefinition): number {
  const total = (lengths: number[]) => lengths.reduce((sum, length) => sum + length, 0);
  const everywhere =
    total(exclusions.map(({ message }) => message.length)) +
    total(roles.map(({ label }) => label.length));
  const own = new Map(
    derivations.map(({ id, label, rules = [] }) => [
      id,
      label.length + total(rules.map(({ reason }) => reason.length)),
    ]),
  );
  const joined = new Set(derivations.flatMap(({ parts = [] }) => parts));
  return total(
    derivations
      .filter(({ id }) => !joined.has(id))
      .map(({ id, parts = [] }) => everywhere + total([id, ...parts].map((p) => own.get(p) ?? 0))),
  );
}

/** Field ids are unique across the whole form, columns included. */
function collectFields(
  definition: FormDefinition,
  report: (path: string, message: string) => void,
): Map<string, FieldEntry> {
  const fields = new Map<string, FieldEntry>();
  const add = (field: FieldDefinition, path: string, isColumn: boolean) => {
    const existing = fields.get(field.id);
    if (existing) report(`${path}.id`, `duplicate field id "${field.id}" (also ${existing.path})`);
    else fields.set(field.id, { field, path, isColumn });
  };
  definition.sections.forEach((section, s) => {
    section.fields.forEach((field, f) => {
      const path = `$.sections[${s}].fields[${f}]`;
      add(field, path, false);
      field.columns?.forEach((column, c) => {
        add(column, `${path}.columns[${c}]`, true);
      });
    });
  });
  return fields;
}

function uniqueIds({ definition, report }: CheckContext): void {
  const groups: [string, readonly { id: string }[]][] = [
    ['roles', definition.roles],
    ['sections', definition.sections],
    ['infoBlocks', definition.infoBlocks],
  ];
  for (const [name, items] of groups) {
    const seen = new Set<string>();
    items.forEach((item, i) => {
      if (seen.has(item.id)) report(`$.${name}[${i}].id`, `duplicate id "${item.id}"`);
      seen.add(item.id);
    });
  }
}

function calendarShape(
  field: FieldDefinition,
  path: string,
  fields: CheckContext['fields'],
  report: CheckContext['report'],
): void {
  if (field.type !== 'calendar' && field.type !== 'payrollTable') {
    if (field.monthFrom !== undefined) {
      report(`${path}.monthFrom`, 'only calendars and payroll tables have monthFrom');
    }
    return;
  }
  if (field.type === 'calendar' && !field.options)
    report(path, 'a calendar needs options (its marks)');
  // The day cell shows the first letter of the mark, so the letters must tell the marks apart.
  const letters = new Set<string>();
  field.options?.forEach((mark, i) => {
    const letter = mark.label.trim().charAt(0).toLocaleUpperCase('de-DE');
    if (letters.has(letter)) {
      report(
        `${path}.options[${i}].label`,
        `marks must start with different letters ("${letter}")`,
      );
    }
    letters.add(letter);
  });
  if (field.monthFrom === undefined) {
    report(path, `a ${field.type} needs monthFrom`);
    return;
  }
  const month = fields.get(field.monthFrom);
  if (!month) report(`${path}.monthFrom`, `unknown field "${field.monthFrom}"`);
  else if (month.field.type !== 'month' || month.isColumn || month.field.role !== field.role) {
    report(`${path}.monthFrom`, 'monthFrom must name a top-level month field of the same role');
  }
}

/** A payroll table stands on its own; one with late values follows the table it adds to. */
function payrollTables({ definition, report }: CheckContext): void {
  const earlier = new Map<string, FieldDefinition>();
  definition.sections.forEach((section, s) => {
    section.fields.forEach((field, f) => {
      const path = `$.sections[${s}].fields[${f}]`;
      const { supplements } = field;
      field.columns?.forEach((column, c) => {
        if (column.type === 'payrollTable') {
          report(`${path}.columns[${c}]`, 'a payroll table cannot be a column');
        }
      });
      if (supplements !== undefined) {
        const table = earlier.get(supplements);
        const at = `${path}.supplements`;
        if (field.type !== 'payrollTable') report(at, 'only payroll tables supplement another');
        if (table?.type !== 'payrollTable' || table.role !== field.role) {
          report(at, `"${supplements}" must be an earlier payroll table of the same role`);
        } else if (table.supplements !== undefined || table.monthFrom !== field.monthFrom) {
          report(at, `"${supplements}" must be the table of the month itself`);
        }
        if (field.masterData !== undefined) report(at, 'its columns come from the other table');
      }
      earlier.set(field.id, field);
    });
  });
}

/** Row titles and further pages of a table name its own columns; every column on one page at most. */
function tablePages(field: FieldDefinition, path: string, report: CheckContext['report']): void {
  (field.columns ?? []).forEach((column, c) => {
    if (column.carryFrom === undefined) return;
    const at = `${path}.columns[${c}].carryFrom`;
    const source = field.columns?.find((other) => other.id === column.carryFrom);
    if (!source || source.id === column.id) {
      report(at, `"${column.carryFrom}" is not another column of this table`);
    } else if (source.type !== column.type) {
      report(at, `"${column.carryFrom}" must have the type ${column.type}`);
    }
    if (column.required) report(at, 'a column filled from last month cannot be required');
  });
  if (field.type !== 'repeatGroup') {
    if (field.rowTitle) report(`${path}.rowTitle`, 'only tables have a row title');
    if (field.pages) report(`${path}.pages`, 'only tables have pages');
    return;
  }
  const columns = new Set((field.columns ?? []).map((column) => column.id));
  const title = new Set<string>();
  field.rowTitle?.forEach((id, i) => {
    const at = `${path}.rowTitle[${i}]`;
    if (!columns.has(id)) report(at, `"${id}" is not a column of this table`);
    if (title.has(id)) report(at, `"${id}" is named twice`);
    title.add(id);
  });
  const onPage = new Map<string, string>();
  const pageIds = new Set<string>();
  field.pages?.forEach((page, p) => {
    const at = `${path}.pages[${p}]`;
    if (pageIds.has(page.id)) report(`${at}.id`, `duplicate page id "${page.id}"`);
    pageIds.add(page.id);
    page.columns.forEach((id, c) => {
      if (!columns.has(id)) report(`${at}.columns[${c}]`, `"${id}" is not a column of this table`);
      else if (onPage.has(id)) {
        report(`${at}.columns[${c}]`, `"${id}" is already on page "${onPage.get(id) ?? ''}"`);
      } else if (title.has(id)) {
        report(`${at}.columns[${c}]`, `"${id}" names the row and belongs on the first page`);
      }
      onPage.set(id, page.id);
    });
  });
  if (field.pages && (field.columns ?? []).every((column) => onPage.has(column.id))) {
    report(`${path}.pages`, 'the first page needs at least one column');
  }
}

function fieldShapes({ fields, roleIds, report }: CheckContext): void {
  for (const { field, path, isColumn } of fields.values()) {
    if (!roleIds.has(field.role)) report(`${path}.role`, `unknown role "${field.role}"`);
    const isChoice = field.type === 'choice' || field.type === 'multiChoice';
    if (isChoice && !field.options && !field.optionsFrom) {
      report(path, `${field.type} field needs options`);
    }
    if (!isChoice && field.type !== 'calendar' && field.options) {
      report(`${path}.options`, `only choice fields and calendars have options`);
    }
    calendarShape(field, path, fields, report);
    tablePages(field, path, report);
    if (!isColumn && field.carryFrom !== undefined) {
      report(`${path}.carryFrom`, 'only table columns have carryFrom');
    }
    if (field.optionsFrom !== undefined) {
      const at = `${path}.optionsFrom`;
      if (field.type !== 'choice') report(at, 'only choice fields take options from a list');
      if (field.options) report(at, 'either options or optionsFrom');
      if (!REFERENCE_LISTS[field.optionsFrom]) report(at, `unknown list "${field.optionsFrom}"`);
    }
    if (field.suggestionsFrom !== undefined) {
      const at = `${path}.suggestionsFrom`;
      if (field.type !== 'text') report(at, 'only text fields take suggestions from a list');
      if (field.textFormat !== undefined) report(at, 'either textFormat or suggestionsFrom');
      // Otherwise it names an earlier answer (suggestionSources).
      if (!REFERENCE_LISTS[field.suggestionsFrom] && !fields.has(field.suggestionsFrom)) {
        report(at, `unknown list or field "${field.suggestionsFrom}"`);
      }
    }
    const optionIds = new Set<string>();
    field.options?.forEach((option, i) => {
      if (optionIds.has(option.id)) {
        report(`${path}.options[${i}].id`, `duplicate option id "${option.id}"`);
      }
      optionIds.add(option.id);
    });
    if (field.type === 'repeatGroup' && !field.columns) report(path, 'repeatGroup needs columns');
    if (field.type !== 'repeatGroup' && field.columns) {
      report(`${path}.columns`, 'only repeatGroup fields have columns');
    }
    if (isColumn && field.type === 'repeatGroup') report(path, 'repeat groups cannot be nested');
    if (isColumn && field.type === 'file') report(path, 'a table column cannot hold a file');
    if (field.rowLabel !== undefined && field.type !== 'repeatGroup') {
      report(`${path}.rowLabel`, 'only tables have a row label');
    }
    if (isColumn && field.id === 'rowId')
      report(`${path}.id`, '"rowId" is reserved for the row id');
    // A column belongs to its table's role; its only condition is a row condition (showIf on
    // earlier columns of the same row, see rowConditions). Refused is what only top-level fields act on.
    for (const key of [
      'requiredIf',
      'initial',
      'masterData',
      'masterDataCases',
      'computed',
      'suggestedText',
      'fromRole',
      'explainer',
      'quickAnswers',
    ] as const) {
      if (isColumn && field[key] !== undefined)
        report(`${path}.${key}`, `table columns cannot have ${key}`);
    }
    for (const column of field.columns ?? []) {
      if (column.role !== field.role) {
        report(
          `${path}.columns`,
          `column "${column.id}" must belong to the table's role "${field.role}"`,
        );
      }
    }
    if (field.multiline !== undefined && field.type !== 'text') {
      report(`${path}.multiline`, 'only text fields can be multiline');
    }
    for (const key of ['unit', 'decimals', 'signed', 'min', 'max', 'step', 'warnAbove'] as const) {
      if (field[key] !== undefined && field.type !== 'number') {
        report(`${path}.${key}`, `only number fields have ${key}`);
      }
    }
    if (field.decimals !== undefined && field.decimals > MAX_NUMBER_DECIMALS) {
      report(`${path}.decimals`, `at most ${MAX_NUMBER_DECIMALS} decimal places`);
    }
    for (const key of ['min', 'max', 'step', 'warnAbove'] as const) {
      const bound = field[key];
      if (bound === undefined || field.type !== 'number') continue;
      const places = String(bound).split('.')[1]?.length ?? 0;
      if (places > (field.decimals ?? 0))
        report(`${path}.${key}`, 'more decimal places than the field');
      if (bound < 0 && field.signed !== true)
        report(`${path}.${key}`, 'negative, but the field is not signed');
    }
    if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
      report(`${path}.max`, 'is below "min"');
    }
    if (field.step !== undefined && field.step <= 0) report(`${path}.step`, 'must be above 0');
    if (field.warnAbove !== undefined && field.max !== undefined && field.warnAbove >= field.max) {
      report(`${path}.warnAbove`, 'must be below "max"');
    }
    if (field.maxRows !== undefined) {
      if (field.type !== 'repeatGroup' && field.type !== 'payrollTable')
        report(`${path}.maxRows`, 'only tables have maxRows');
      else if (field.maxRows > TABLE_ROWS_LIMIT)
        report(`${path}.maxRows`, `at most ${TABLE_ROWS_LIMIT} rows`);
    }
    for (const key of ['maxLength', 'deuevRule'] as const) {
      if (field[key] !== undefined && field.type !== 'text') {
        report(`${path}.${key}`, `only text fields have ${key}`);
      }
    }
    if (field.suggestedText !== undefined) {
      const at = `${path}.suggestedText`;
      const templates = [field.suggestedText].flat();
      if (field.type === 'date') {
        const other = templates.filter((template) => template !== 'today');
        const birthDate = (template: string) => {
          const [id, ...more] = placeholderIds(template);
          return (
            id !== undefined &&
            more.length === 0 &&
            template === `{${id}}` &&
            fields.get(id)?.field.type === 'svNumber'
          );
        };
        if (!other.every(birthDate)) {
          report(
            at,
            'a date field can only suggest "today" or the birth date in an svNumber field',
          );
        } else if (other.length > 0 && other.length < templates.length) {
          report(at, 'suggests today or a birth date, not both');
        }
      } else if (field.type !== 'text') {
        report(at, 'only text and date fields suggest an answer');
      }
      if (field.masterData !== undefined || field.masterDataCases !== undefined) {
        report(at, 'a master-data field is filled from the link, not suggested');
      }
    }
    for (const key of ['minDate', 'maxDate'] as const) {
      const day = field[key];
      if (day === undefined) continue;
      if (field.type !== 'date') report(`${path}.${key}`, `only date fields have ${key}`);
      else if (day !== 'today' && !isIsoDate(day)) {
        report(`${path}.${key}`, `"${day}" is not a calendar date`);
      }
    }
    // Against `today` there is nothing to compare until the day itself.
    if (
      field.minDate !== undefined &&
      field.maxDate !== undefined &&
      field.minDate !== 'today' &&
      field.maxDate !== 'today' &&
      field.minDate > field.maxDate
    ) {
      report(`${path}.maxDate`, 'lies before "minDate"');
    }
    if (field.carryOver === 'nextMonth' && field.type !== 'month') {
      report(`${path}.carryOver`, '"nextMonth" only for month fields');
    }
    if (field.textFormat !== undefined && field.type !== 'text') {
      report(`${path}.textFormat`, 'only text fields have a text format');
    }
    field.quickAnswers?.forEach((quick, q) => {
      const at = `${path}.quickAnswers[${q}].value`;
      if (!QUICK_ANSWER_TYPES.includes(field.type) && field.optionsFrom === undefined) {
        report(`${path}.quickAnswers`, 'only typed fields have quick answers');
        return;
      }
      // A field required only under a condition may offer it: the button shows while it is not
      // required (e.g. "Keine Postleitzahl" for a state without postcodes, 2026-11-06).
      if (quick.value === null) {
        if (field.required) report(at, 'a required field cannot be left empty');
        return;
      }
      const normalized = normalizeFieldValue(field, quick.value);
      if (!normalized.ok) report(at, `not a valid answer (${normalized.issue})`);
    });
    if (field.carryRowsIf) {
      if (field.type !== 'repeatGroup') {
        report(`${path}.carryRowsIf`, 'only tables have carryRowsIf');
      } else if (field.carryOver === false) {
        report(`${path}.carryRowsIf`, 'a table that is not taken over cannot filter its rows');
      }
      const columns = new Map((field.columns ?? []).map((column) => [column.id, column]));
      forEachLeaf(field.carryRowsIf, `${path}.carryRowsIf`, (leaf, leafPath) => {
        const column = columns.get(leaf.field);
        if (!column) {
          report(`${leafPath}.field`, `"${leaf.field}" is not a column of this table`);
          return;
        }
        const problem = leafProblem(leaf, column);
        if (problem) {
          report(`${leafPath}.${problem.at === 'field' ? 'field' : problem.at}`, problem.message);
        }
      });
    }
  }
}

/**
 * showIf (available for input) and requiredIf (conditionally required) reference fields of the
 * same role only; every leaf must fit its target field. Only showIf affects visibility, so only
 * showIf dependencies must be acyclic.
 */
function conditions({ fields, report }: CheckContext): void {
  const dependsOn = new Map<string, string[]>();
  for (const { field, path, isColumn } of fields.values()) {
    if (field.required && field.requiredIf) {
      report(`${path}.requiredIf`, 'use either "required": true or "requiredIf", not both');
    }
    for (const kind of ['showIf', 'requiredIf'] as const) {
      const condition = field[kind];
      // A column's showIf is a row condition (rowConditions).
      if (!condition || isColumn) continue;
      const targets: string[] = [];
      forEachLeaf(condition, `${path}.${kind}`, (leaf, leafPath) => {
        targets.push(leaf.field);
        const target = fields.get(leaf.field);
        if (!target) return report(`${leafPath}.field`, `unknown field "${leaf.field}"`);
        if (target.field.role !== field.role) {
          report(`${leafPath}.field`, `${kind} may only reference fields of the same role`);
        }
        if (target.isColumn)
          report(`${leafPath}.field`, `${kind} cannot reference a repeat-group column`);
        if (kind === 'requiredIf' && leaf.field === field.id) {
          report(`${leafPath}.field`, 'a field cannot make itself required');
        }
        const problem = leafProblem(leaf, target.field);
        if (problem) report(`${leafPath}.${problem.at}`, problem.message);
      });
      if (kind === 'showIf') dependsOn.set(field.id, targets);
    }
  }
  const cycle = findCycle(dependsOn);
  if (cycle) report('$', `showIf conditions form a cycle: ${cycle.join(' → ')}`);
}

/**
 * Row conditions (Tobias 2026-11-01: hours only for an hourly wage): a column's showIf names only
 * columns of the same table that come before it, so a row is judged on its own and in order.
 */
function rowConditions({ definition, report }: CheckContext): void {
  definition.sections.forEach((section, s) => {
    section.fields.forEach((table, f) => {
      const earlier = new Map<string, FieldDefinition>();
      table.columns?.forEach((column, c) => {
        if (column.showIf) {
          forEachLeaf(
            column.showIf,
            `$.sections[${s}].fields[${f}].columns[${c}].showIf`,
            (leaf, at) => {
              const target = earlier.get(leaf.field);
              if (!target) {
                report(`${at}.field`, `"${leaf.field}" is not an earlier column of this table`);
                return;
              }
              const problem = leafProblem(leaf, target);
              if (problem) report(`${at}.${problem.at}`, problem.message);
            },
          );
        }
        earlier.set(column.id, column);
      });
    });
  });
}

/**
 * Suggestions from an answer: an earlier top-level field of the same role — a table with row titles
 * (e.g. the employees) or a multi-line text (e.g. the Lohnarten from the link).
 */
function suggestionSources({ definition, report }: CheckContext): void {
  const earlier = new Map<string, FieldDefinition>();
  definition.sections.forEach((section, s) => {
    section.fields.forEach((field, f) => {
      const check = (candidate: FieldDefinition, at: string) => {
        const id = candidate.suggestionsFrom;
        if (id === undefined || REFERENCE_LISTS[id]) return;
        const source = earlier.get(id);
        if (!source) {
          report(at, `"${id}" must be an earlier field of the form`);
          return;
        }
        if (source.role !== candidate.role) report(at, `"${id}" belongs to another role`);
        const fits =
          (source.type === 'repeatGroup' && source.rowTitle !== undefined) ||
          (source.type === 'text' && source.multiline === true);
        if (!fits) report(at, `"${id}" must be a table with rowTitle or a multi-line text`);
      };
      const path = `$.sections[${s}].fields[${f}]`;
      check(field, `${path}.suggestionsFrom`);
      field.columns?.forEach((column, c) => {
        check(column, `${path}.columns[${c}].suggestionsFrom`);
      });
      earlier.set(field.id, field);
    });
  });
}

/** Returns one cycle (start … start) in the dependency graph, if any. */
export function findCycle(graph: ReadonlyMap<string, readonly string[]>): string[] | undefined {
  const done = new Set<string>();
  const stack: string[] = [];
  const visit = (node: string): string[] | undefined => {
    const index = stack.indexOf(node);
    if (index >= 0) return [...stack.slice(index), node];
    if (done.has(node)) return undefined;
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    stack.pop();
    done.add(node);
    return undefined;
  };
  for (const node of graph.keys()) {
    const cycle = visit(node);
    if (cycle) return cycle;
  }
  return undefined;
}

function computedFields({ fields, report }: CheckContext): void {
  for (const { field, path } of fields.values()) {
    if (!field.computed) continue;
    if (!Object.hasOwn(COMPUTE_FUNCTIONS, field.computed.fn)) {
      report(`${path}.computed.fn`, `unknown compute function "${field.computed.fn}"`);
    }
    field.computed.args.forEach((arg, i) => {
      if (!fields.has(arg)) report(`${path}.computed.args[${i}]`, `unknown field "${arg}"`);
    });
  }
}

function roles({ definition, fields, report }: CheckContext): void {
  /** Per conditional role the role that decides it. */
  const decidedBy = new Map<string, RoleId | undefined>(
    definition.roles.map((role) => [
      role.id,
      role.requiredIf && triggerRoleOf(definition, role.requiredIf),
    ]),
  );
  definition.roles.forEach((role, i) => {
    const path = `$.roles[${i}]`;
    const condition = role.requiredIf;
    if (condition?.kind === 'answer') {
      const owners = new Set<RoleId>();
      forEachLeaf(condition.when, `${path}.requiredIf.when`, (leaf, leafPath) => {
        const target = fields.get(leaf.field);
        if (!target || target.isColumn) {
          report(`${leafPath}.field`, `unknown field "${leaf.field}"`);
          return;
        }
        owners.add(target.field.role);
        const problem = leafProblem(leaf, target.field);
        if (problem) {
          report(`${leafPath}.${problem.at === 'field' ? 'field' : problem.at}`, problem.message);
        }
      });
      if (owners.has(role.id)) {
        report(`${path}.requiredIf.when`, 'must reference fields of another role');
      } else if (owners.size > 1) {
        report(`${path}.requiredIf.when`, 'all fields must belong to one role');
      } else {
        // A deciding role may be conditional itself (a chain), but the chain must not come back.
        const seen = new Set<string>([role.id]);
        let next: string | undefined = [...owners][0];
        while (next !== undefined && !seen.has(next)) {
          seen.add(next);
          next = decidedBy.get(next);
        }
        if (next !== undefined) {
          report(`${path}.requiredIf.when`, 'the deciding roles form a cycle');
        }
      }
      if (role.signature !== 'required') {
        report(`${path}.signature`, 'a conditional role must sign ("required")');
      }
    } else if (condition) {
      const target = fields.get(condition.birthDateField);
      if (!target) {
        report(`${path}.requiredIf.birthDateField`, `unknown field "${condition.birthDateField}"`);
      } else if (target.field.type !== 'date') {
        report(`${path}.requiredIf.birthDateField`, 'must reference a date field');
      } else if (target.field.role === role.id) {
        report(`${path}.requiredIf.birthDateField`, 'must belong to another role');
      } else {
        // The person whose age triggers the guardian must sign as well — no signature, no transmission.
        const subject = definition.roles.find((candidate) => candidate.id === target.field.role);
        if (subject && subject.signature !== 'required') {
          report(
            `${path}.requiredIf.birthDateField`,
            `role "${subject.id}" must sign ("required")`,
          );
        }
      }
      if (role.signature !== 'required') {
        report(`${path}.signature`, 'a conditional role must sign ("required")');
      }
    }
    if (role.signerNameField !== undefined) {
      const name = fields.get(role.signerNameField);
      const fieldPath = `${path}.signerNameField`;
      if (!name) report(fieldPath, `unknown field "${role.signerNameField}"`);
      else if (name.isColumn || name.field.role !== role.id) {
        report(fieldPath, 'must be a top-level field of the same role');
      } else if (name.field.type !== 'text' || !name.field.required || name.field.showIf) {
        report(fieldPath, 'must be a required, always visible text field');
      }
    }
    const hasFields = [...fields.values()].some((entry) => entry.field.role === role.id);
    if (!hasFields && role.signature === 'none') {
      report(path, `role "${role.id}" has neither fields nor a signature`);
    }
    if (role.prefills === true) {
      if (role.signature !== 'none') report(`${path}.prefills`, 'a prefilling role does not sign');
      if (role.requiredIf) report(`${path}.prefills`, 'a prefilling role is never conditional');
      if (definition.roles.every((other) => other.prefills === true)) {
        report(`${path}.prefills`, 'another role must fill in what it prefills');
      }
    }
  });
}

/** A conditional notice reads fields of its own role, like a field's showIf, and says why. */
function infoBlocks({ definition, fields, roleIds, report }: CheckContext): void {
  definition.infoBlocks.forEach((block, i) => {
    const path = `$.infoBlocks[${i}]`;
    if (!roleIds.has(block.role)) report(`${path}.role`, `unknown role "${block.role}"`);
    if (!isIsoDate(block.asOf)) report(`${path}.asOf`, `"${block.asOf}" is not a calendar date`);
    if (block.showIf) {
      forEachLeaf(block.showIf, `${path}.showIf`, (leaf, leafPath) => {
        const target = fields.get(leaf.field);
        if (!target) return report(`${leafPath}.field`, `unknown field "${leaf.field}"`);
        if (target.field.role !== block.role) {
          report(`${leafPath}.field`, 'showIf may only reference fields of the same role');
        }
        if (target.isColumn)
          report(`${leafPath}.field`, 'showIf cannot reference a repeat-group column');
        const problem = leafProblem(leaf, target.field);
        if (problem) report(`${leafPath}.${problem.at}`, problem.message);
      });
      if (block.because === undefined) report(`${path}.because`, 'a conditional notice says why');
    } else if (block.because !== undefined) {
      report(`${path}.because`, 'only conditional notices explain their condition');
    }
  });
}

function consistencyRules({ definition, fields, report }: CheckContext): void {
  definition.consistencyRules.forEach((rule, i) => {
    const path = `$.consistencyRules[${i}].fields`;
    rule.fields.forEach((id, f) => {
      if (!fields.has(id)) report(`${path}[${f}]`, `unknown field "${id}"`);
    });
    if (rule.fields[0] === rule.fields[1]) report(path, 'compares a field with itself');
  });
}

function matchKeys({ definition, fields, roleIds, report }: CheckContext): void {
  definition.matchKeys.forEach((key, i) => {
    const path = `$.matchKeys[${i}].fields`;
    const entries = Object.entries(key.fields);
    if (entries.length < 2) report(path, 'a match key links at least 2 roles');
    for (const [role, id] of entries) {
      if (!roleIds.has(role)) report(`${path}.${role}`, `unknown role "${role}"`);
      const target = fields.get(id);
      if (!target) report(`${path}.${role}`, `unknown field "${id}"`);
      else if (target.field.role !== role) {
        report(`${path}.${role}`, `field "${id}" belongs to role "${target.field.role}"`);
      }
    }
  });
}

/**
 * A preselection is a valid answer of a yes/no or choice field. Of a question with a condition it waits
 * in the draft until the question is asked (January 2027: the basic data nobody is asked for at a change).
 */
function initialValues({ fields, report }: CheckContext): void {
  for (const { field, path, isColumn } of fields.values()) {
    if (field.initial === undefined) continue;
    const at = `${path}.initial`;
    if (field.type === 'boolean') {
      if (typeof field.initial !== 'boolean') report(at, 'expected a boolean');
    } else if (field.type === 'choice') {
      if (!optionsOf(field).some((option) => option.id === field.initial)) {
        report(at, `"${String(field.initial)}" is not an option id`);
      }
    } else {
      report(at, 'only yes/no and choice fields can be preselected');
    }
    if (isColumn) report(at, 'only top-level fields can be preselected');
  }
}

/** `{fieldId}` in question, help and suggested texts names an earlier field of the same role. */
function placeholders({ definition, report }: CheckContext): void {
  const seen = new Map<string, FieldDefinition>();
  definition.sections.forEach((section, s) => {
    section.fields.forEach((field, f) => {
      const texts = [
        ['question', field.question ?? ''],
        ['help', field.help ?? ''],
        ...[field.suggestedText ?? []].flat().map((text) => ['suggestedText', text] as const),
      ] as const;
      for (const [key, text] of texts) {
        for (const id of placeholderIds(text)) {
          const target = seen.get(id);
          if (!target) {
            report(`$.sections[${s}].fields[${f}].${key}`, `"{${id}}" must name an earlier field`);
          } else if (target.role !== field.role) {
            report(`$.sections[${s}].fields[${f}].${key}`, `"{${id}}" belongs to another role`);
          }
        }
      }
      seen.set(field.id, field);
    });
  });
}

/** Column types a named test may read as the list of the column's values. */
const COLUMN_ARGUMENT_TYPES: ReadonlySet<FieldType> = new Set([
  'money',
  'boolean',
  'choice',
  'date',
  'number',
  'text',
]);

/** Typed fields (an input box), the only ones with quick-answer buttons. */
const QUICK_ANSWER_TYPES: readonly FieldType[] = [
  'text',
  'date',
  'iban',
  'taxId',
  'svNumber',
  'betriebsnummer',
  'money',
  'number',
  'month',
];

/**
 * Field types a bookmark link can carry: one string, yes/no as "ja"/"nein", a multiple choice as
 * its option ids joined by commas (masterData.ts, 2026-11-26), a payroll table its columns.
 */
const MASTER_DATA_TYPES: readonly FieldType[] = [
  'text',
  'date',
  'choice',
  'multiChoice',
  'boolean',
  'iban',
  'taxId',
  'svNumber',
  'betriebsnummer',
  'money',
  'number',
  'month',
  'payrollTable',
];

/**
 * The interview asks in form order, so a field can only become available through an earlier
 * answer; otherwise its question would appear behind the person. requiredIf may look ahead (phone
 * or e-mail) — the summary before signing catches that.
 */
function interviewOrder({ definition, report }: CheckContext): void {
  const position = new Map(
    definition.sections.flatMap((section) => section.fields).map((field, i) => [field.id, i]),
  );
  definition.sections.forEach((section, s) => {
    section.fields.forEach((field, f) => {
      if (!field.showIf) return;
      const own = position.get(field.id) ?? 0;
      forEachLeaf(field.showIf, `$.sections[${s}].fields[${f}].showIf`, (leaf, leafPath) => {
        const target = position.get(leaf.field);
        if (target !== undefined && target >= own) {
          report(
            `${leafPath}.field`,
            `"${leaf.field}" must come before "${field.id}" (interview order)`,
          );
        }
      });
    });
  });
}

/**
 * A joint page (`jointPages`) opens complete and stays as it is: preselected yes/no and choice questions
 * of one role, always asked, one after the other in one section; no question on two pages.
 */
function jointPages({ definition, fields, report }: CheckContext): void {
  const ids = new Set<string>();
  const placed = new Set<FieldId>();
  definition.jointPages?.forEach((page, p) => {
    const path = `$.jointPages[${p}]`;
    if (ids.has(page.id)) report(`${path}.id`, `duplicate page "${page.id}"`);
    ids.add(page.id);
    page.fields.forEach((id, f) => {
      const at = `${path}.fields[${f}]`;
      const field = fields.get(id)?.field;
      if (!field) return report(at, `unknown field "${id}"`);
      if (placed.has(id)) report(at, `"${id}" is on a joint page already`);
      placed.add(id);
      if (field.type !== 'boolean' && field.type !== 'choice') {
        report(at, `"${id}" must be a yes/no or choice field`);
      } else if (field.optionsFrom !== undefined) {
        report(at, `"${id}" takes its options from a list: a page of its own`);
      }
      if (field.initial === undefined) report(at, `"${id}" needs a preselection (initial)`);
      if (field.showIf !== undefined || field.fromRole !== undefined) {
        report(at, `"${id}" must always be asked (no showIf, no fromRole)`);
      }
    });
    const inOneRow = definition.sections.some((section) => {
      const order = section.fields.map((field) => field.id);
      const start = order.indexOf(page.fields[0] ?? '');
      return start >= 0 && page.fields.every((id, f) => order[start + f] === id);
    });
    if (!inOneRow) report(`${path}.fields`, 'must follow each other in one section, in form order');
    if (new Set(page.fields.map((id) => fields.get(id)?.field.role)).size > 1) {
      report(`${path}.fields`, 'must belong to one role');
    }
  });
}

/** The role recommended to begin takes part in every questionnaire and is no mere preselection. */
function startingRole({ definition, report }: CheckContext): void {
  if (definition.startsWith === undefined) return;
  const role = definition.roles.find((one) => one.id === definition.startsWith);
  if (!role) report('$.startsWith', `unknown role "${definition.startsWith}"`);
  else if (role.requiredIf !== undefined || role.prefills === true) {
    report('$.startsWith', `"${role.id}" does not take part in every questionnaire`);
  }
}

/** A sheet to hand out is a notice another role confirms (`handout`). */
function handouts({ definition, report }: CheckContext): void {
  definition.sections.forEach((section, s) => {
    section.fields.forEach((field, f) => {
      if (field.handout === undefined) return;
      const path = `$.sections[${s}].fields[${f}].handout`;
      const block = definition.infoBlocks.find((one) => one.id === field.handout);
      if (!block) report(path, `unknown notice "${field.handout}"`);
      else if (block.role === field.role) report(path, 'the notice must be for another role');
      else if (block.sheet === undefined) report(path, `"${block.id}" has no text for a sheet`);
    });
  });
}

/**
 * A master-data key names one top-level single-value field per form. Cases name their key by a
 * condition over earlier fields of the same role (the link is filled in form order) and may narrow
 * a choice to the answers that fit the case.
 */
function masterDataKeys({ definition, fields, report }: CheckContext): void {
  const seen = new Map<string, string>();
  const claim = (key: string, fieldId: string, at: string) => {
    if (key === MASTER_DATA_FORM_KEY) report(at, `"${key}" is reserved for the form a link opens`);
    if (key === MASTER_DATA_END_KEY) report(at, `"${key}" is reserved for the end of a link`);
    const other = seen.get(key);
    if (other !== undefined) report(at, `key "${key}" is already used by "${other}"`);
    else seen.set(key, fieldId);
  };
  const position = new Map(
    definition.sections.flatMap((section) => section.fields).map((field, i) => [field.id, i]),
  );
  for (const { field, path, isColumn } of fields.values()) {
    if (field.masterData === undefined && field.masterDataCases === undefined) continue;
    const at = `${path}.${field.masterData === undefined ? 'masterDataCases' : 'masterData'}`;
    if (isColumn || !MASTER_DATA_TYPES.includes(field.type)) {
      report(at, 'only single values (top-level, no lists or tables) can be master data');
    }
    if (field.masterData !== undefined && field.masterDataCases !== undefined) {
      report(`${path}.masterDataCases`, 'use either "masterData" or "masterDataCases", not both');
    }
    if (field.masterData !== undefined) claim(field.masterData, field.id, at);
    const own = new Set(optionsOf(field).map((option) => option.id));
    field.masterDataCases?.forEach((entry, i) => {
      const casePath = `${path}.masterDataCases[${i}]`;
      claim(entry.key, field.id, `${casePath}.key`);
      forEachLeaf(entry.when, `${casePath}.when`, (leaf, leafPath) => {
        const target = fields.get(leaf.field);
        if (!target) return report(`${leafPath}.field`, `unknown field "${leaf.field}"`);
        if (target.field.role !== field.role || target.isColumn) {
          report(`${leafPath}.field`, 'must be a top-level field of the same role');
        }
        if ((position.get(leaf.field) ?? 0) >= (position.get(field.id) ?? 0)) {
          report(`${leafPath}.field`, `"${leaf.field}" must come before "${field.id}"`);
        }
        const problem = leafProblem(leaf, target.field);
        if (problem) report(`${leafPath}.${problem.at}`, problem.message);
      });
      if (entry.options === undefined) return;
      if (field.type !== 'choice') {
        report(`${casePath}.options`, 'only choice fields narrow their options');
        return;
      }
      const unknown = entry.options.filter((id) => !own.has(id));
      if (unknown.length > 0) {
        report(`${casePath}.options`, `"${unknown.join('", "')}" is not an option id`);
      }
      if (new Set(entry.options).size !== entry.options.length) {
        report(`${casePath}.options`, 'lists an option twice');
      }
    });
  }
}

/** Linked parts belong to two different unconditional roles; each pair is listed once. */
function partLinks({ definition, roleIds, report }: CheckContext): void {
  const pairs = new Set<string>();
  definition.partLinks?.forEach((pair, i) => {
    const path = `$.partLinks[${i}]`;
    for (const role of pair) {
      if (!roleIds.has(role)) report(path, `unknown role "${role}"`);
      else if (definition.roles.find((candidate) => candidate.id === role)?.requiredIf) {
        report(path, `role "${role}" is conditional and binds the person's part itself`);
      }
    }
    if (pair[0] === pair[1]) report(path, 'links a role with itself');
    const key = [...pair].sort().join(' ');
    if (pairs.has(key)) report(path, `the pair ${pair.join(' / ')} is listed twice`);
    pairs.add(key);
  });
}

/** Hints: unique ids, a condition or a test, known fields (any role) and a known test function. */
function checkHintRules(context: CheckContext): void {
  hintListRules(context, context.definition.checkHints ?? [], '$.checkHints');
  hintListRules(context, context.definition.exclusions ?? [], '$.exclusions');
  const { cases = [], except = [] } = context.definition.commonCases ?? {};
  const asHints = (list: readonly CommonCase[]) =>
    list.map(({ label, ...entry }) => ({ ...entry, message: label }));
  hintListRules(context, asHints(cases), '$.commonCases.cases');
  hintListRules(context, asHints(except), '$.commonCases.except');
  if (context.definition.commonCases && !context.definition.derivations) {
    context.report('$.commonCases', 'common cases need derivations: the mark stands above them');
  }
  const ids = new Set<string>();
  const derivations = context.definition.derivations ?? [];
  const byId = new Map(derivations.map((derivation) => [derivation.id, derivation]));
  derivations.forEach((derivation, i) => {
    const path = `$.derivations[${i}]`;
    if (ids.has(derivation.id))
      context.report(`${path}.id`, `duplicate derivation id "${derivation.id}"`);
    ids.add(derivation.id);
    if ((derivation.rules === undefined) === (derivation.parts === undefined)) {
      context.report(path, 'a derivation has either rules or parts');
    }
    const seenParts = new Set<string>();
    derivation.parts?.forEach((part, p) => {
      const at = `${path}.parts[${p}]`;
      const target = byId.get(part);
      if (!target) context.report(at, `unknown derivation "${part}"`);
      else if (target.parts || part === derivation.id) {
        context.report(at, `"${part}" must be a derivation with rules`);
      }
      if (seenParts.has(part)) context.report(at, `"${part}" is listed twice`);
      seenParts.add(part);
    });
    (derivation.rules ?? []).forEach((rule, r) => {
      const at = `${path}.rules[${r}]`;
      // Without a value it only asks for a check of what a later rule gives, so it names when.
      const doubt = rule.check === true && (rule.when !== undefined || rule.test !== undefined);
      const values = [rule.value, rule.valueFrom].filter((value) => value !== undefined).length;
      if (values > 1 || (values === 0 && !doubt)) {
        context.report(at, 'a rule has either value or valueFrom');
      }
      if (rule.valueFrom !== undefined) {
        const target = context.fields.get(rule.valueFrom);
        if (!target || target.isColumn || !['text', 'date'].includes(target.field.type)) {
          context.report(
            `${at}.valueFrom`,
            `"${rule.valueFrom}" must be a top-level text or date field`,
          );
        }
      }
    });
    // Rules share the shape of hints; a rule without condition and test is the fallback.
    hintListRules(
      context,
      (derivation.rules ?? []).map((rule, r) => ({
        id: `rule${r}`,
        message: rule.reason,
        ...(rule.when === undefined ? {} : { when: rule.when }),
        ...(rule.test === undefined ? {} : { test: rule.test }),
      })),
      `${path}.rules`,
      true,
    );
  });
}

/** Check hints and exclusions share their shape: a condition and/or a named test. */
function hintListRules(
  { fields, report }: CheckContext,
  hints: readonly CheckHint[],
  listPath: string,
  fallbackAllowed = false,
): void {
  const ids = new Set<string>();
  hints.forEach((hint, i) => {
    const path = `${listPath}[${i}]`;
    if (ids.has(hint.id)) report(`${path}.id`, `duplicate hint id "${hint.id}"`);
    ids.add(hint.id);
    if (!hint.when && !hint.test && !fallbackAllowed) {
      report(path, 'a hint needs a condition or a test');
    }
    if (hint.when) {
      forEachLeaf(hint.when, `${path}.when`, (leaf, leafPath) => {
        const target = fields.get(leaf.field);
        if (!target || target.isColumn) {
          report(`${leafPath}.field`, `unknown field "${leaf.field}"`);
          return;
        }
        const problem = leafProblem(leaf, target.field);
        if (problem) {
          report(`${leafPath}.${problem.at === 'field' ? 'field' : problem.at}`, problem.message);
        }
      });
    }
    if (hint.test) {
      // A test may name a table column of the COLUMN_ARGUMENT_TYPES (e.g. the kind and start of the
      // other jobs for the Minijob test): it stands for the column's values per row.
      const problem = hintTestProblem(hint.test, (id) => {
        const target = fields.get(id);
        return target && (!target.isColumn || COLUMN_ARGUMENT_TYPES.has(target.field.type))
          ? target.field
          : undefined;
      });
      if (problem) report(`${path}.test`, problem);
    }
    if (hint.showWhileFilling) {
      // The one filling in sees the hint: it may read only that role's own answers, no table column.
      const read = [...(hint.when ? leafFields(hint.when) : []), ...(hint.test?.args ?? [])].map(
        (id) => fields.get(id),
      );
      const roles = new Set(read.map((target) => (target?.isColumn ? '' : target?.field.role)));
      if (roles.size !== 1 || roles.has('') || roles.has(undefined)) {
        report(
          `${path}.showWhileFilling`,
          'a hint shown while filling reads the answers of one role only',
        );
      }
    }
  });
}

const leafFields = (condition: Condition): FieldId[] => {
  const ids: FieldId[] = [];
  forEachLeaf(condition, '$', (leaf) => ids.push(leaf.field));
  return ids;
};

/** What only an asked field can use: a never asked one (`fromRole.onlyTaken`) refuses them. */
const ONLY_TAKEN_REFUSES = [
  'requiredIf',
  'question',
  'help',
  'voluntary',
  'masterData',
  'masterDataCases',
  'quickAnswers',
  'suggestedText',
  'explainer',
] as const satisfies readonly (keyof FieldDefinition)[];

/** Options of the other field named per field as missing; the search for more of them stops there. */
const NAMED_OPTIONS = 5;

/** The first ids of `ids` that `known` does not have (`NAMED_OPTIONS`). */
function firstMissing(ids: Iterable<string>, known: (id: string) => boolean): string[] {
  const missing: string[] = [];
  for (const id of ids) {
    if (!known(id)) missing.push(id);
    if (missing.length === NAMED_OPTIONS) break;
  }
  return missing;
}

/**
 * fromRole: another role's top-level field of the same type, itself not taken from a third role
 * (two fields may propose each other, both `changeable`);
 * a choice offers every option of the other field (it may add its own, e.g. "Weiß ich nicht"),
 * or `map` translates every one of them into an own option.
 */
function fromRoleFields({ fields, report }: CheckContext): void {
  // Many fields may take over from the same one: its options are looked up once.
  const optionIds = new Map<FieldDefinition, ReadonlySet<string>>();
  const idsOf = (field: FieldDefinition): ReadonlySet<string> => {
    const ids = optionIds.get(field) ?? new Set(optionsOf(field).map((option) => option.id));
    optionIds.set(field, ids);
    return ids;
  };
  for (const { field, path } of fields.values()) {
    const from = field.fromRole;
    if (!from) continue;
    const at = `${path}.fromRole`;
    if (from.role === field.role) {
      report(`${at}.role`, 'must name another role');
      continue;
    }
    if (from.onlyTaken === true && (from.changeable === true || field.required)) {
      report(`${at}.onlyTaken`, 'a never asked field is neither changeable nor required');
    }
    if (from.onlyTaken === true) {
      const asked = ONLY_TAKEN_REFUSES.filter((key) => field[key] !== undefined);
      if (asked.length > 0) {
        report(`${at}.onlyTaken`, `a never asked field has no ${asked.join(', ')}`);
      }
    }
    const source = fields.get(from.field);
    if (!source || source.isColumn) {
      report(`${at}.field`, `unknown field "${from.field}"`);
      continue;
    }
    if (source.field.role !== from.role) {
      report(`${at}.field`, `"${from.field}" belongs to role "${source.field.role}"`);
    }
    // A mutual pair is fine when both only propose (changeable): whoever comes second is
    // preselected from the first, nobody decides (Tobias 2026-11-24: the person's name).
    const back = source.field.fromRole;
    const mutual =
      back !== undefined &&
      back.field === field.id &&
      back.role === field.role &&
      back.changeable === true &&
      from.changeable === true;
    if (back && !mutual) report(`${at}.field`, 'the other field is taken over itself');
    if (source.field.type !== field.type) {
      report(`${at}.field`, `must have the type of "${from.field}" (${source.field.type})`);
    }
    if (field.type === 'repeatGroup' || field.type === 'payrollTable')
      report(at, 'tables cannot be taken from another role');
    if (field.initial !== undefined)
      report(`${path}.initial`, 'a taken-over field has no preselection');
    const own = idsOf(field);
    const theirs = idsOf(source.field);
    const { map } = from;
    if (map !== undefined) {
      // A translation (2026-11-26): every answer of the other field to one own option.
      if (field.type !== 'choice') report(`${at}.map`, 'only a choice can translate answers');
      if (back !== undefined)
        report(`${at}.map`, 'two fields proposing each other translate nothing');
      for (const option of firstMissing(theirs, (id) => Object.hasOwn(map, id))) {
        report(`${at}.map`, `answer "${option}" of the other field is not translated`);
      }
      for (const [key, target] of Object.entries(map)) {
        if (!theirs.has(key))
          report(`${at}.map.${key}`, `"${key}" is no answer of the other field`);
        if (!own.has(target)) report(`${at}.map.${key}`, `"${target}" is no option of this field`);
      }
    } else {
      for (const option of firstMissing(theirs, (id) => own.has(id))) {
        report(`${path}.options`, `option "${option}" of the other field is missing`);
      }
    }
  }
}

/**
 * validity: a required, always available date or month field of the form decides which version
 * applies; the period is a real date range.
 */
function validityRule({ definition, fields, report }: CheckContext): void {
  const validity = definition.validity;
  if (!validity) return;
  const path = '$.validity';
  const target = fields.get(validity.field);
  if (!target || target.isColumn) {
    report(`${path}.field`, `unknown field "${validity.field}"`);
  } else {
    const field = target.field;
    if (field.type !== 'date' && field.type !== 'month') {
      report(`${path}.field`, 'must be a date or month field');
    }
    if (!field.required || field.showIf || field.fromRole) {
      report(`${path}.field`, 'must be required and always available');
    }
  }
  if (!isIsoDate(validity.from)) report(`${path}.from`, 'not a calendar date');
  if (validity.until !== undefined) {
    if (!isIsoDate(validity.until)) report(`${path}.until`, 'not a calendar date');
    else if (validity.until < validity.from) report(`${path}.until`, 'lies before "from"');
  }
}

/** `because` explains a condition, so only fields with one carry it. */
function becauseTexts({ definition, fields, report }: CheckContext): void {
  for (const { field, path } of fields.values()) {
    if (field.because === undefined) continue;
    if (!field.showIf && !field.requiredIf && !field.fromRole) {
      report(`${path}.because`, 'only fields with showIf, requiredIf or fromRole explain them');
    }
  }
  definition.roles.forEach((role, i) => {
    if (role.because !== undefined && !role.requiredIf) {
      report(`$.roles[${i}].because`, 'only conditional roles explain their condition');
    }
  });
}

const DEFINITION_RULES: readonly DefinitionRule[] = [
  uniqueIds,
  fieldShapes,
  conditions,
  rowConditions,
  suggestionSources,
  payrollTables,
  computedFields,
  roles,
  infoBlocks,
  consistencyRules,
  matchKeys,
  initialValues,
  masterDataKeys,
  partLinks,
  interviewOrder,
  jointPages,
  startingRole,
  handouts,
  checkHintRules,
  placeholders,
  fromRoleFields,
  becauseTexts,
  validityRule,
  dateOrderRule,
  optionConditions,
  exclusiveOptions,
];

/**
 * An option's showIf (optionConditions.ts, 2026-11-13): never in a table column; every leaf names a
 * known top-level field with a value it can have; a field of the same role is asked before, so the
 * offered answers never depend on what comes later.
 */
function optionConditions({ definition, fields, report }: CheckContext): void {
  const position = new Map(
    definition.sections.flatMap((section) => section.fields).map((field, i) => [field.id, i]),
  );
  for (const { field, path, isColumn } of fields.values()) {
    (field.options ?? []).forEach((option, o) => {
      if (!option.showIf) return;
      const at = `${path}.options[${o}].showIf`;
      if (isColumn) {
        report(at, 'table columns have no option conditions');
        return;
      }
      forEachLeaf(option.showIf, at, (leaf, leafPath) => {
        const target = fields.get(leaf.field);
        if (!target || target.isColumn) {
          report(`${leafPath}.field`, `unknown field "${leaf.field}"`);
          return;
        }
        const problem = leafProblem(leaf, target.field);
        if (problem) {
          report(`${leafPath}.${problem.at === 'field' ? 'field' : problem.at}`, problem.message);
        }
        const before = (position.get(leaf.field) ?? -1) < (position.get(field.id) ?? -1);
        if (target.field.role === field.role && !before) {
          report(
            `${leafPath}.field`,
            `"${leaf.field}" must come before "${field.id}" (interview order)`,
          );
        }
      });
    });
  }
}

/**
 * An option chosen only alone (`exclusive`, e.g. „keiner davon“): only in a multiple choice, at most
 * one per field — the refusal names it.
 */
function exclusiveOptions({ fields, report }: CheckContext): void {
  for (const { field, path } of fields.values()) {
    const exclusive = (field.options ?? []).flatMap((option, o) =>
      option.exclusive === true ? [o] : [],
    );
    if (exclusive.length === 0) continue;
    if (field.type !== 'multiChoice') {
      for (const o of exclusive) {
        report(`${path}.options[${o}].exclusive`, 'only a multiple choice has an exclusive option');
      }
    } else if (exclusive.length > 1) {
      report(`${path}.options[${exclusive[1] ?? 0}].exclusive`, 'at most one exclusive option');
    }
  }
}

/**
 * notBefore/notAfter (dateOrder.ts): only on date fields, naming another date field of the same
 * role that is asked before it, so the second of the two dates is the one checked as it is typed.
 * Table columns have no order yet.
 */
function dateOrderRule({ definition, fields, report }: CheckContext): void {
  const position = new Map(
    definition.sections.flatMap((section) => section.fields).map((field, i) => [field.id, i]),
  );
  for (const { field, path, isColumn } of fields.values()) {
    for (const [relation, otherId] of dateOrderRules(field)) {
      const at = `${path}.${relation}`;
      const other = fields.get(otherId)?.field;
      if (field.type !== 'date') report(at, `only date fields have ${relation}`);
      else if (isColumn) report(at, 'table columns have no date order yet');
      else if (!other) report(at, `unknown field "${otherId}"`);
      else if (otherId === field.id) report(at, 'a field cannot be compared with itself');
      else if (other.type !== 'date') report(at, `"${otherId}" is not a date field`);
      else if (other.role !== field.role) report(at, `"${otherId}" belongs to another role`);
      else if ((position.get(otherId) ?? -1) >= (position.get(field.id) ?? -1)) {
        report(at, `"${otherId}" must come before "${field.id}" (interview order)`);
      }
    }
  }
}
