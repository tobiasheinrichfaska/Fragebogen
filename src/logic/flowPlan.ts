// The flow plan (Ablaufplan) of a form for people: which station fills what, in which order the
// interview asks, which answers open which questions and why (`because`). Generated from the
// definition alone, like the catalogue; src/build/flowPlanPage.ts renders it as one HTML page.
import { describeCondition, forEachLeaf } from './conditions';
import { fieldDependencies } from './dependencies';
import { placeholderIds } from './display';
import {
  describeFieldRules,
  fieldLabelIn,
  fieldsById,
  fieldsOfRole,
  infoBlockFields,
  infoBlocksOfRole,
  roleLabel,
} from './form';
import type { RegisteredForm } from './formRegistry';
import { describeHint } from './hints';
import { REFERENCE_LISTS } from './options';
import { optionText, PREFILLS_ONLY, translationText } from './catalogue';
import { describeValidity } from './validity';
import type { Condition, FieldDefinition, FieldId, FormDefinition, RoleDefinition } from './model';

export interface FlowStep {
  /** Running number within the station, in interview order. */
  number: number;
  fieldId: FieldId;
  label: string;
  /** What the interview asks (placeholders shown as ‹Label›). */
  question: string;
  kind: string;
  /** 0 = always asked; n = rests on an answer of level n-1. */
  level: number;
  requirement: string;
  /** When the question is asked at all, e.g. "erst wenn …". */
  when?: string;
  /** Numbers of the questions of this station the condition looks at. */
  dependsOn: number[];
  because?: string;
  /** Another station decides the answer, e.g. "Arbeitgeber: „Art der Lohnsteuer“". */
  fromRole?: string;
  /** The other station only proposes it (`fromRole.changeable`): asked with it, free to change. */
  proposed?: boolean;
  /** Never asked (`fromRole.onlyTaken`): it holds only what the other station's part gives. */
  onlyTaken?: boolean;
  /** Numbers of the questions this answer opens or makes required. */
  opens: number[];
  /** Help text of a decision point: it often says why the question comes first. */
  help?: string;
}

export interface FlowSection {
  title: string;
  steps: FlowStep[];
}

export interface LaterNotice {
  /** Title with its condition, e.g. "Keine Vorsteuer (nur wenn …)". */
  title: string;
  /** Numbers of the questions the condition reads. */
  after: number[];
  /** Another station can fix them all: then none is asked and the notice comes first. */
  fixed: boolean;
}

export interface FlowStation {
  role: RoleDefinition;
  /** "immer" or the condition under which the station is needed. */
  needed: string;
  because?: string;
  signature: string;
  /** Notices without a condition: the interview shows them first. */
  notices: string[];
  /** Conditional notices, shown after the last asked question their condition reads. */
  laterNotices: LaterNotice[];
  sections: FlowSection[];
}

export interface FlowPlan {
  id: string;
  version: string;
  title: string;
  definitionHash: string;
  /** "gilt für „…“ vom … bis …", when the version states its validity. */
  validity?: string;
  /** What the questionnaire does not cover. */
  limits: string[];
  /** Special cases that block signing and passing on, with the answers that lead there. */
  exclusions: string[];
  /** Notes on the order of the stations. */
  order: string[];
  stations: FlowStation[];
}

const SIGNATURE: Readonly<Record<RoleDefinition['signature'], string>> = {
  required: 'unterschreibt',
  optional: 'schließt ab, Unterschrift freiwillig',
  none: 'schließt ohne Unterschrift ab',
};

const KIND: Readonly<Record<FieldDefinition['type'], string>> = {
  text: 'Text',
  date: 'Datum',
  choice: 'Auswahl',
  multiChoice: 'Mehrfachauswahl',
  boolean: 'Ja/Nein',
  iban: 'IBAN',
  taxId: 'Steuer-ID',
  svNumber: 'Versicherungsnummer',
  betriebsnummer: 'Betriebsnummer',
  money: 'Betrag',
  repeatGroup: 'Tabelle',
  payrollTable: 'Lohntabelle',
  file: 'Datei',
  number: 'Zahl',
  month: 'Monat',
  calendar: 'Kalender',
};

function leaves(condition: Condition | undefined): FieldId[] {
  const ids: FieldId[] = [];
  if (condition) forEachLeaf(condition, '$', (leaf) => ids.push(leaf.field));
  return ids;
}

function shown(definition: FormDefinition, text: string): string {
  const fields = fieldsById(definition);
  return placeholderIds(text).reduce(
    (out, id) => out.replace(`{${id}}`, `„‹${fieldLabelIn(fields, id)}›“`),
    text,
  );
}

function kindOf(definition: FormDefinition, field: FieldDefinition): string {
  const list = field.optionsFrom === undefined ? undefined : REFERENCE_LISTS[field.optionsFrom];
  const hints =
    field.suggestionsFrom === undefined ? undefined : REFERENCE_LISTS[field.suggestionsFrom];
  const options = list
    ? `aus der Liste „${list.title}“ (${list.options.length} Einträge; ${list.source})`
    : hints
      ? `Vorschläge aus der Liste „${hints.title}“ (${hints.options.length} Einträge; ${hints.source}), freie Eingabe mit Hinweis`
      : field.options
          ?.map((option) =>
            // The condition may read any role's answers.
            optionText(option, (when) => describeCondition(when, fieldsById(definition))),
          )
          .join(' · ');
  // A column's condition names columns of its own table.
  const own = new Map((field.columns ?? []).map((column) => [column.id, column]));
  const columns = field.columns
    ?.map((column) =>
      column.showIf
        ? `${column.label} (nur wenn ${describeCondition(column.showIf, own)})`
        : column.label,
    )
    .join(' · ');
  if (options) return `${KIND[field.type]}: ${options}`;
  if (columns) return `${KIND[field.type]} mit den Spalten ${columns}`;
  return KIND[field.type];
}

function stationNeeded(definition: FormDefinition, role: RoleDefinition): string {
  if (role.prefills === true) return PREFILLS_ONLY;
  const condition = role.requiredIf;
  if (!condition) return 'immer';
  if (condition.kind === 'minorOnSigning') {
    const birth = fieldsById(definition).get(condition.birthDateField)?.label ?? '';
    return `nur wenn die Person laut „${birth}“ am Tag ihrer Unterschrift unter 18 ist`;
  }
  return `nur wenn ${describeCondition(condition.when, fieldsById(definition))}`;
}

/** Order notes: free order, linking, and which station should go first and why. */
function orderNotes(definition: FormDefinition): string[] {
  const notes = [
    'Die Reihenfolge der Stationen ist frei: auf einem Gerät nacheinander („Wer füllt jetzt aus?“) ' +
      'oder über die PDF von Station zu Station.',
  ];
  if (definition.startsWith !== undefined) {
    notes.push(
      `Empfohlen: ${roleLabel(definition, definition.startsWith)} zuerst; die eigene Datei enthält dann ` +
        'keine Angaben der anderen Teile.',
    );
  }
  for (const [a, b] of definition.partLinks ?? []) {
    notes.push(
      `${roleLabel(definition, a)} und ${roleLabel(definition, b)}: Wer zuletzt abschließt, ` +
        'bestätigt die aktuelle Fassung des anderen Teils; erst dann sind beide verknüpft.',
    );
  }
  const fields = fieldsById(definition);
  const bySource = new Map<string, FieldDefinition[]>();
  for (const field of fields.values()) {
    if (!field.fromRole) continue;
    const key = `${field.fromRole.role}>${field.role}`;
    bySource.set(key, [...(bySource.get(key) ?? []), field]);
  }
  for (const [key, all] of bySource) {
    const [from = '', to = ''] = key.split('>');
    const labelsOf = (list: readonly FieldDefinition[]) =>
      list.map((field) => `„${field.label}“`).join(', ');
    const taken = all.filter((field) => field.fromRole?.changeable !== true);
    const proposed = all.filter((field) => field.fromRole?.changeable === true);
    const asked = taken.filter((field) => field.fromRole?.onlyTaken !== true);
    const never = taken.filter((field) => field.fromRole?.onlyTaken === true);
    const source = roleLabel(definition, from);
    const target = roleLabel(definition, to);
    if (taken.length > 0) {
      notes.push(
        `Empfohlen: ${source} zuerst. Dann übernimmt der Fragebogen ` +
          `${labelsOf(taken)} in den Teil „${target}“ und fragt dort nur, was dazu passt.` +
          (asked.length > 0
            ? ` Ist „${target}“ zuerst dran, wird ${labelsOf(asked)} dort gefragt.`
            : '') +
          (never.length > 0
            ? ` ${labelsOf(never)} wird dort nie gefragt; ist „${target}“ zuerst dran, bleibt ` +
              'die Angabe leer.'
            : ''),
      );
    }
    // A proposal is no reason for an order: it is asked either way, often in both directions.
    if (proposed.length > 0) {
      notes.push(
        `Liegt der abgeschlossene Teil „${source}“ schon vor, steht im Teil „${target}“ schon da: ` +
          `${labelsOf(proposed)}. Gefragt wird es trotzdem und bleibt änderbar.`,
      );
    }
  }
  for (const role of definition.roles) {
    if (role.requiredIf) {
      notes.push(
        `${role.label} kommt nur dazu, ${stationNeeded(definition, role).replace(/^nur /, '')}.`,
      );
    }
  }
  return notes;
}

function stationOf(definition: FormDefinition, role: RoleDefinition): FlowStation {
  const fields = fieldsById(definition);
  const own = fieldsOfRole(definition, role.id);
  const blocks = infoBlocksOfRole(definition, role.id);
  const numbers = new Map(own.map((field, i) => [field.id, i + 1]));
  const dependencies = fieldDependencies(definition);
  const numbered = (ids: readonly FieldId[]) => [
    ...new Set(ids.flatMap((id) => numbers.get(id) ?? [])),
  ];
  const requiredBy = (id: FieldId) =>
    own.filter((other) => leaves(other.requiredIf).includes(id)).map((other) => other.id);
  const step = (field: FieldDefinition): FlowStep => {
    const { input, requirement } = describeFieldRules(definition, field);
    const source = field.fromRole && fields.get(field.fromRole.field);
    return {
      number: numbers.get(field.id) ?? 0,
      fieldId: field.id,
      label: field.label,
      question: shown(definition, field.question ?? field.label),
      kind: kindOf(definition, field),
      level: dependencies.get(field.id)?.level ?? 0,
      requirement,
      ...(field.showIf ? { when: input } : {}),
      dependsOn: numbered([...leaves(field.showIf), ...leaves(field.requiredIf)]),
      ...(field.because === undefined ? {} : { because: field.because }),
      ...(field.fromRole && source
        ? {
            fromRole:
              `${roleLabel(definition, field.fromRole.role)}: „${source.label}“` +
              (field.fromRole.map === undefined
                ? ''
                : ` (übersetzt: ${translationText(field, source, field.fromRole.map)})`),
          }
        : {}),
      ...(field.fromRole?.changeable === true ? { proposed: true } : {}),
      ...(field.fromRole?.onlyTaken === true ? { onlyTaken: true } : {}),
      opens: numbered([...(dependencies.get(field.id)?.enables ?? []), ...requiredBy(field.id)]),
      ...(field.help !== undefined &&
      ((dependencies.get(field.id)?.enables.length ?? 0) > 0 || requiredBy(field.id).length > 0)
        ? { help: shown(definition, field.help) }
        : {}),
    };
  };
  return {
    role,
    needed: stationNeeded(definition, role),
    ...(role.because === undefined ? {} : { because: role.because }),
    signature: SIGNATURE[role.signature],
    notices: blocks.filter((block) => block.showIf === undefined).map((block) => block.title),
    laterNotices: blocks.flatMap((block) =>
      block.showIf === undefined
        ? []
        : [
            {
              title: `${block.title} (nur wenn ${describeCondition(block.showIf, fields)})`,
              after: numbered(infoBlockFields(block)).sort((a, b) => a - b),
              fixed: infoBlockFields(block).every((id) => {
                const source = fields.get(id)?.fromRole;
                return source !== undefined && source.changeable !== true;
              }),
            },
          ],
    ),
    sections: definition.sections
      .map((section) => ({
        title: section.title,
        steps: section.fields.filter((field) => field.role === role.id).map(step),
      }))
      .filter((section) => section.steps.length > 0),
  };
}

export function flowPlan(form: RegisteredForm): FlowPlan {
  const { definition } = form;
  return {
    id: definition.id,
    version: definition.version,
    title: definition.title,
    definitionHash: form.definitionHash,
    ...(describeValidity(definition) === undefined
      ? {}
      : { validity: describeValidity(definition) ?? '' }),
    limits: definition.limits ?? [],
    exclusions: (definition.exclusions ?? []).map(
      (exclusion) => `${exclusion.message} Gesperrt, ${describeHint(exclusion, definition)}.`,
    ),
    order: orderNotes(definition),
    stations: definition.roles.map((role) => stationOf(definition, role)),
  };
}

/** Conditional questions or stations without a `because` — a draft must explain every one. */
export function unexplainedConditions(definition: FormDefinition): string[] {
  const missing: string[] = [];
  for (const field of fieldsById(definition).values()) {
    const conditional = field.showIf ?? field.requiredIf ?? field.fromRole;
    if (conditional && field.because === undefined) missing.push(field.id);
  }
  for (const role of definition.roles) {
    if (role.requiredIf && role.because === undefined) missing.push(`role:${role.id}`);
  }
  return missing;
}
