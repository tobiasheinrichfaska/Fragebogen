// Master-data import file for DATEV Lohn und Gehalt (Kanzleiebene: Extras | Stammdatenimport) and the
// Erfassungsblatt in the order of its masks, from a questionnaire and an export mapping (data). Pure:
// the screen encodes the text (windows1252.ts) and downloads it. Nothing is guessed — a value that
// cannot be written is left out and named; what only the Kanzlei knows it enters per questionnaire.
import { evaluateCondition } from './conditions';
import { isIsoDate } from './dates';
import { derive, isRareCase, proposalLine, RARE_CASE, type DerivationResult } from './derivations';
import { displayValue } from './display';
import {
  inputProblem,
  subFields,
  type EmployeeMode,
  type ExportField,
  type ExportInput,
  type ExportMapping,
  type ExportRecord,
  type ExportValue,
} from './exportMapping';
import { fieldsById } from './form';
import { valuesOf } from './hints';
import { firstNamed, shortened, shortLabel } from './issues';
import { canonicalize } from './jcs';
import type { FieldId, FormDefinition, Questionnaire } from './model';
import { listCodesOf, listEntryOf, listOf, optionsOf, startsWithNamePart } from './options';
import {
  BIRTH_NAME,
  BIRTH_NAME_PARTS,
  NOT_IN_FILE,
  PAY_KIND,
  payrollFactsOf,
  saysNothing,
  STATES_CHANGE,
  type PayrollFact,
} from './payrollFacts';
import { currentPart } from './questionnaire';
import { roleRequirement } from './requirements';
import { encodeWindows1252 } from './windows1252';

export interface SheetRow {
  mask: string;
  /** Target field, with the sub-field of a combination field ("Land › Staatsname"). */
  field: string;
  /** The value as written into the file; empty = nothing to enter. */
  value: string;
  problem?: string;
  /** To be checked (e.g. a value the program's description does not list, a doubtful proposal). */
  note?: string;
}

export interface LugEntries {
  mandantennummer?: string;
  mitarbeiternummer?: string;
  /** neu: the import creates the employee; vorhanden: it only completes an existing one. */
  mode?: EmployeeMode;
  /** What stands in the boxes of the mapping's inputs, by input id; an untouched box is missing. */
  inputs?: Readonly<Record<string, string>>;
}

export interface LugImport {
  /** The import file, or undefined while a blocking problem is open. */
  text?: string;
  sheet: SheetRow[];
  /** Values left out, with the reason. */
  problems: string[];
  /** Values written that should be checked in the program's import report. */
  notes: string[];
  /** Proposals on the sheet the app itself is not sure of, each once with its reason. */
  checks: string[];
  /** What an employee the program knows already keeps there, because no import file ends it. */
  stays: string[];
  /** Why no file can be written (e.g. missing Mandantennummer). */
  blocking: string[];
  /** Whom the file is about — to compare with the program before reading it in. */
  employee: {
    number: string;
    /** Where the number comes from: entered in the station, the questionnaire, or nowhere. */
    source: 'entered' | 'form' | 'none';
    name: string;
    firstName: string;
    start: string;
  };
  /** Asked before the download (the number decides which employee the file changes). */
  confirm?: string;
}

export interface NeededInput {
  input: ExportInput;
  /** Entered value (an emptied box: empty), else the default; empty when neither. */
  value: string;
  problem?: string;
  /** Answers that help to fill it in, e.g. the health insurer the person named. */
  context: { label: string; value: string }[];
}

/** The text typed or picked in the box of an input with a list, and the value it was entered as. */
export interface TypedInput {
  text: string;
  value: string;
}

/**
 * What the box of an input with a list shows: the typed text while it still stands for the value in
 * use, else that value — a part read in later may bring it, and questionnaires joined or taken apart
 * have entries of their own.
 */
export function inputText(needed: NeededInput, typed: TypedInput | undefined): string {
  if (typed?.value.trim() === needed.value) return typed.text;
  const chosen = needed.input.options?.find((option) => option.value === needed.value);
  return chosen ? `${chosen.value} – ${chosen.label}` : needed.value;
}

/** What was typed for an input, and the answers it was typed for (`answersBeside`). */
export interface EnteredInput {
  text: string;
  beside: string;
}

/**
 * Per input the answers a typed value belongs to, as one text: those shown next to it and next to the
 * other inputs of its target field – the KK-Nr. belongs to the insurer shown at the Betriebsnummer.
 */
export function answersBeside(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  mapping: ExportMapping,
): Record<string, string> {
  const { valueOf } = valuesOf(questionnaire, definition);
  const fields = mapping.records.flatMap((record) =>
    record.fields.map((field) => new Set(field.values.flatMap(inputIdsOf))),
  );
  const shownAt = new Map((mapping.inputs ?? []).map((input) => [input.id, input.context ?? []]));
  return Object.fromEntries(
    [...shownAt.keys()].map((id) => {
      const together = new Set([
        id,
        ...fields.filter((ids) => ids.has(id)).flatMap((ids) => [...ids]),
      ]);
      const shown = [...together].sort().flatMap((one) => shownAt.get(one) ?? []);
      return [id, canonicalize(shown.map(valueOf))];
    }),
  );
}

/**
 * The typed inputs that still count: once a newer version changed the answers a value was typed for,
 * it is asked anew – the old insurer's number went out with the new one's (audit 2026-12-26).
 */
export function inputsInUse(
  entered: Readonly<Record<string, EnteredInput>>,
  beside: Readonly<Record<string, string>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entered).flatMap(([id, typed]) =>
      typed.beside === beside[id] ? [[id, typed.text]] : [],
    ),
  );
}

const baseName = (name: string) => {
  const open = name.indexOf('(');
  return open < 0 ? name : name.slice(0, open).trim();
};

/** `from`: the fields whose answer it is. */
type Resolved =
  /** `check`: the proposal the value comes from, when it needs a closer look. */
  | { text: string; note?: string; check?: DerivationResult; from?: readonly FieldId[] }
  | { empty: true }
  /** An input the Kanzlei has not filled in (its label). */
  | { missing: string }
  | { problem: string; from?: readonly FieldId[] };

function format(text: string, value: ExportValue): Resolved {
  switch (value.format ?? 'text') {
    case 'date':
      return isIsoDate(text)
        ? { text: `${text.slice(8, 10)}.${text.slice(5, 7)}.${text.slice(0, 4)}` }
        : { problem: `„${text}“ ist kein Datum` };
    case 'month':
      return /^\d{4}-\d{2}(?:-\d{2})?$/.test(text)
        ? { text: `${text.slice(5, 7)}/${text.slice(0, 4)}` }
        : { problem: `„${text}“ ist kein Monat` };
    case 'decimal':
      return /^-?\d+(?:\.\d+)?$/.test(text)
        ? { text: text.replace('.', ',') }
        : { problem: `„${text}“ ist keine Zahl` };
    case 'jn':
      return text === 'true'
        ? { text: 'J' }
        : text === 'false'
          ? { text: 'N' }
          : { problem: `„${text}“ ist kein Ja/Nein` };
    case 'factor': {
      const digits = /^0?[.,](\d{1,3})$/.exec(text)?.[1];
      return digits === undefined
        ? { problem: `„${text}“ ist kein Faktor wie 0,912 – bitte von Hand eintragen` }
        : { text: `0,${digits}` };
    }
    default:
      return { text };
  }
}

/** Values of the import file are separated by ";"; text that needs it goes in double quotes. */
function escape(text: string): Resolved {
  if (/["\n\r]/.test(text)) return { problem: 'enthält Anführungszeichen oder Zeilenumbrüche' };
  return { text: /[;]|^\s|\s$/.test(text) ? `"${text}"` : text };
}

/** A value as it goes into the file: a character the file cannot show keeps this value out of it. */
function writable(result: Resolved): Resolved {
  if (!('text' in result)) return result;
  const encoded = encodeWindows1252(result.text);
  return encoded.ok
    ? result
    : {
        ...(result.from === undefined ? {} : { from: result.from }),
        problem: `„${result.text}“ enthält Zeichen, die die Importdatei nicht darstellen kann (${encoded.unsupported.join(', ')}) – bitte von Hand eintragen`,
      };
}

/** Input ids a value uses, nested `first` sources included. */
function inputIdsOf(value: ExportValue): string[] {
  return [
    ...(value.input === undefined ? [] : [value.input]),
    ...(value.first ?? []).flatMap(inputIdsOf),
  ];
}

/** Evaluates the mapping's values against a questionnaire and the Kanzlei's entries. */
function resolverFor(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  mapping: ExportMapping,
  entered: Readonly<Record<string, string>>,
) {
  const values = valuesOf(questionnaire, definition);
  const applies = (when: ExportInput['when']) =>
    when === undefined || evaluateCondition(when, values.valueOf);
  const fields = fieldsById(definition);
  const derived = derive(questionnaire, definition);
  const rareCase = isRareCase(questionnaire, definition, derived);
  const proposals = new Map(derived.map((d) => [d.id, d] as const));
  const inputs = new Map((mapping.inputs ?? []).map((input) => [input.id, input] as const));
  // Entered, else prefilled from the questionnaire, else the mapping's default. An emptied box is an
  // entry too: the value it showed must not come back unseen (audit 2026-12-24).
  const inputValue = (input: ExportInput): string => {
    const typed = entered[input.id];
    if (typed !== undefined) return typed.trim();
    const from = input.defaultFrom === undefined ? undefined : resolve(input.defaultFrom);
    return (from && 'text' in from ? from.text : '') || input.default || '';
  };

  const source = (value: ExportValue): Resolved => {
    if (value.blank) return { empty: true };
    if (value.const !== undefined) return { text: value.const };
    if (value.first !== undefined) {
      const results = value.first.map(resolve);
      // The first value wins. A value that cannot be exported (e.g. a free entry without a list
      // code) ends the search, so a fallback never hides it; an input not yet entered does not —
      // it is asked for only when it comes before that value, never from behind it.
      const end = results.findIndex((r) => 'text' in r || 'problem' in r);
      const found = results[end];
      if (found && 'text' in found) return found;
      const before = end === -1 ? results : results.slice(0, end);
      // An optional value never asks for its input, so the input must not hide the problem either.
      const asked = value.optional === true ? undefined : before.find((r) => 'missing' in r);
      return asked ?? found ?? { empty: true };
    }
    if (value.input !== undefined) {
      const input = inputs.get(value.input);
      if (!input || !applies(input.when)) return { empty: true };
      const text = inputValue(input);
      if (text === '') return { missing: input.label };
      const problem = inputProblem(input, text);
      return problem === undefined ? { text } : { problem: `„${input.label}“: ${problem}` };
    }
    if (value.derivation !== undefined) {
      const proposal = proposals.get(value.derivation);
      if (proposal?.status !== 'proposed' || proposal.value === undefined) {
        return { problem: `Vorschlag „${proposal?.label ?? value.derivation}“ fehlt` };
      }
      return { text: proposal.value, ...(proposal.check ? { check: proposal } : {}) };
    }
    if (value.sum !== undefined) {
      const stored = value.sum.map(values.valueOf).filter((v) => typeof v === 'string');
      if (stored.length === 0) return { empty: true };
      // In hundredths: number and amount fields have at most two decimals.
      const total = stored.reduce((sum, v) => sum + Math.round(Number(v) * 100), 0);
      return { text: (total / 100).toFixed(2) };
    }
    if (value.field !== undefined) {
      const stored = values.valueOf(value.field);
      if (stored === null) return { empty: true };
      if (typeof stored === 'boolean') return { text: String(stored) };
      if (typeof stored !== 'string') return { problem: 'Tabellen werden nicht übertragen' };
      if (value.code === undefined) return { text: stored };
      const target = fields.get(value.field);
      const entry = target ? listEntryOf(target, stored) : undefined;
      // A free entry (or an entry without that code) is named, never left blank silently — and a
      // `first` with a fallback must not skip over it.
      if (entry === undefined) {
        return { problem: `„${stored}“ steht nicht in der Liste – bitte von Hand eintragen` };
      }
      const code = listCodesOf(listOf(target ?? {}) ?? '', entry)[value.code];
      return code === undefined
        ? { problem: `Für „${stored}“ ist kein Schlüssel hinterlegt – bitte von Hand eintragen` }
        : { text: code };
    }
    return { empty: true };
  };

  // Own keys only: a crafted answer "constructor" must not find a member of Object.prototype.
  const entryFor = (table: Readonly<Record<string, string>> | undefined, key: string) =>
    table !== undefined && Object.hasOwn(table, key) ? table[key] : undefined;

  const resolve = (value: ExportValue): Resolved => {
    const result = converted(value);
    const read = value.field === undefined ? value.sum : [value.field];
    return read !== undefined && ('text' in result || 'problem' in result)
      ? { ...result, from: read }
      : result;
  };

  const converted = (value: ExportValue): Resolved => {
    if (value.when !== undefined && !applies(value.when)) return { empty: true };
    const found = source(value);
    if (!('text' in found)) return found;
    let text = found.text;
    if (value.slice) text = text.slice(value.slice[0], value.slice[1]);
    if (value.derivation !== undefined && text.includes('?')) {
      return { problem: `Vorschlag „${text}“ ist noch offen` };
    }
    const nameParts = value.field === BIRTH_NAME && startsWithNamePart(text);
    const note =
      entryFor(value.notes, text) ??
      value.note ??
      found.note ??
      (nameParts ? BIRTH_NAME_PARTS : undefined);
    text = entryFor(value.spelling, text) ?? text;
    if (value.map) {
      const mapped = entryFor(value.map, text);
      if (mapped === undefined) {
        const field = value.field === undefined ? undefined : fields.get(value.field);
        const shown = field ? (optionsOf(field).find((o) => o.id === text)?.label ?? text) : text;
        return { problem: `für „${shown}“ gibt es keine Zuordnung` };
      }
      text = mapped;
    }
    if (text === '') return { empty: true };
    const formatted = format(text, value);
    if (!('text' in formatted)) return formatted;
    if (value.maxLength !== undefined && [...formatted.text].length > value.maxLength) {
      return {
        problem: `„${formatted.text}“ ist zu lang für das Lohnprogramm (höchstens ${value.maxLength} Zeichen) – bitte von Hand eintragen`,
      };
    }
    const escaped = escape(formatted.text);
    if (!('text' in escaped)) return escaped;
    return {
      ...escaped,
      ...(note === undefined ? {} : { note }),
      ...(found.check === undefined ? {} : { check: found.check }),
      ...(found.from === undefined ? {} : { from: found.from }),
    };
  };

  /** Whether the record is written; a reason when answer and proposal differ about it. */
  const recordState = (record: ExportRecord): 'written' | 'none' | { conflict: string } => {
    if (!applies(record.when)) return 'none';
    if (record.fits === undefined) return 'written';
    const asked = applies(record.fits.when);
    const proposal = proposals.get(record.fits.derivation);
    const value = proposal?.status === 'proposed' ? proposal.value : undefined;
    if (proposal !== undefined && value !== undefined) {
      const shown = `Vorschlag „${proposal.label}“ (${value})`;
      if (asked && record.fits.against.includes(value)) {
        return { conflict: `passt nicht zum ${shown}` };
      }
      if (!asked && record.fits.for.includes(value)) {
        return { conflict: `nach dem ${shown} nötig, nach den Angaben nicht` };
      }
    }
    return asked ? 'written' : 'none';
  };

  /**
   * Whether the record belongs to another kind of employment than this one: neither the answers nor the
   * proposal ask for it. Not while the proposal is open (also „prüfen“, a value no record names), nor
   * where only the record's own condition fails: that says nothing about the kind (review 2026-12-26).
   */
  const ofOtherKind = ({ fits }: ExportRecord): boolean => {
    if (fits === undefined || applies(fits.when)) return false;
    const { status, value = '' } = proposals.get(fits.derivation) ?? {};
    const decided = mapping.records.some(
      ({ fits: other }) =>
        other?.derivation === fits.derivation && [...other.for, ...other.against].includes(value),
    );
    return status === 'proposed' && decided && !fits.for.includes(value);
  };

  return {
    values,
    recordState,
    ofOtherKind,
    applies,
    fields,
    proposals,
    resolve,
    inputValue,
    rareCase,
  };
}

/**
 * What the hand-over proposes before the Kanzlei chose: a stated change of an employment means that the
 * program knows the person (January 2027). Otherwise undefined: a wrong number would change somebody else.
 */
export function proposedMode(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  mapping: ExportMapping,
): EmployeeMode | undefined {
  const { applies } = resolverFor(questionnaire, definition, mapping, {});
  return applies(STATES_CHANGE) ? 'vorhanden' : undefined;
}

/** The inputs the Kanzlei has to fill in for this questionnaire, in the mapping's order. */
export function neededInputs(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  mapping: ExportMapping,
  entered: Readonly<Record<string, string>> = {},
): NeededInput[] {
  return neededBy(resolverFor(questionnaire, definition, mapping, entered), mapping);
}

function neededBy(
  { values, recordState, applies, fields, inputValue }: ReturnType<typeof resolverFor>,
  mapping: ExportMapping,
): NeededInput[] {
  const used = new Set(
    mapping.records
      .filter((record) => recordState(record) === 'written')
      .flatMap((record) => record.fields.flatMap((field) => field.values.flatMap(inputIdsOf))),
  );
  return (mapping.inputs ?? [])
    .filter((input) => used.has(input.id) && applies(input.when))
    .map((input) => {
      const value = inputValue(input);
      const problem = value === '' ? undefined : inputProblem(input, value);
      return {
        input,
        value,
        ...(problem === undefined ? {} : { problem }),
        context: (input.context ?? []).flatMap((id) => {
          const field = fields.get(id);
          const stored = values.valueOf(id);
          return field && stored !== null
            ? [{ label: field.label, value: displayValue(field, stored) }]
            : [];
        }),
      };
    });
}

const CHECK_NOTE = 'Vorschlag – bitte prüfen';
/** At a value of the sheet that the file does not hold, because its field or record stays out. */
export const NOT_WRITTEN = 'nicht übertragen';

/**
 * The parts the form needs and nobody has completed: their questions are unanswered, and the file says
 * nothing about them (audit 2026-12-26). The merge leaves drafts out, so an open part counts as missing
 * at the Kanzlei.
 */
function partsMissing(questionnaire: Questionnaire, definition: FormDefinition): string[] {
  const missing = definition.roles.filter(
    (role) =>
      role.prefills !== true &&
      currentPart(questionnaire, role.id) === undefined &&
      roleRequirement(definition, questionnaire, role).required,
  );
  return firstNamed(
    missing.map(
      ({ label }) =>
        `Der Teil „${shortLabel(label)}“ fehlt – seine Angaben stehen nicht in der Datei.`,
    ),
  );
}

const NUMBER_MESSAGES: Readonly<
  Record<LugImport['employee']['source'], (number: string) => string>
> = {
  none: () =>
    'Mitarbeiternummer fehlt: Der Fragebogen nennt keine Personalnummer. Bitte oben die Nummer aus dem Lohnprogramm eintragen (1 bis 5 Ziffern).',
  form: (number) =>
    `Die Personalnummer laut Fragebogen („${number}“) passt nicht (1 bis 5 Ziffern). Bitte oben die Mitarbeiternummer aus dem Lohnprogramm eintragen.`,
  entered: () => 'Die eingetragene Mitarbeiternummer muss 1 bis 5 Ziffern haben.',
};

/** Why the answer means nothing in this kind of job; undefined where it does, or nobody knows yet. */
function withoutEffect(
  { noEffect }: PayrollFact,
  { applies, proposals }: Pick<ReturnType<typeof resolverFor>, 'applies' | 'proposals'>,
): string | undefined {
  if (noEffect === undefined) return undefined;
  const { status, value = '' } = proposals.get('personengruppe') ?? {};
  const holds =
    (status === 'proposed' && noEffect.personengruppen?.includes(value) === true) ||
    (noEffect.when !== undefined && applies(noEffect.when));
  return holds ? noEffect.reason : undefined;
}

/**
 * The answers a payroll needs that no value of the file and no line about one shows (`handled`), as
 * lines of „Nicht übertragen“.
 */
function factsLeftOut(
  definition: FormDefinition,
  resolver: ReturnType<typeof resolverFor>,
  handled: ReadonlySet<FieldId>,
): string[] {
  const { values, fields } = resolver;
  return payrollFactsOf(definition.id).flatMap((fact) => {
    const field = fields.get(fact.field);
    const answer = values.valueOf(fact.field);
    if (field === undefined || answer === null || handled.has(fact.field)) return [];
    if (saysNothing(answer) && !(answer === false && fact.alsoNo === true)) return [];
    if (fact.laterThan !== undefined) {
      const start = values.valueOf(fact.laterThan);
      if (typeof start !== 'string' || typeof answer !== 'string') return [];
      if (answer.slice(0, 7) <= start.slice(0, 7)) return [];
    }
    const shown = shortened(displayValue(field, answer).replace(/\s*\n\s*/g, '; '), 300);
    const reason = withoutEffect(fact, resolver) ?? fact.reason ?? NOT_IN_FILE;
    return [`Fragebogen – ${shortLabel(field.label)}: ${shown} – ${reason}`];
  });
}

/**
 * What an employee the program knows already keeps there: the file adds and changes, it ends nothing.
 * After a change the old pay ran on beside the new one, and the flat tax of a former Minijob stayed,
 * without a word (audit 2026-12-26). Named are the pay, the records of the mapping that belong to
 * another kind of employment, and the masks the file writes nothing into.
 */
function leftStanding(
  mapping: ExportMapping,
  {
    values,
    recordState,
    ofOtherKind,
  }: Pick<ReturnType<typeof resolverFor>, 'values' | 'recordState' | 'ofOtherKind'>,
  sheet: readonly SheetRow[],
): string[] {
  const labelOf = (field: ExportField) => field.label ?? baseName(field.name);
  const onSheet = new Set(
    sheet.flatMap(({ mask, value, problem }) => (value === '' && !problem ? [] : [mask])),
  );
  const written = new Set(
    mapping.records
      .filter((record) => recordState(record) === 'written')
      .flatMap((record) => record.fields.map((field) => `${record.mask}\n${labelOf(field)}`)),
  );
  const otherKind = mapping.records.flatMap((record) => {
    if (!ofOtherKind(record)) return [];
    const labels = record.fields
      .map(labelOf)
      .filter((label) => !written.has(`${record.mask}\n${label}`));
    return labels.length === 0 ? [] : [{ mask: record.mask, labels: labels.join(', ') }];
  });
  const named = new Set(otherKind.map(({ mask }) => mask));
  const silent = [...new Set(mapping.records.map(({ mask }) => mask))].filter(
    (mask) => !onSheet.has(mask) && !named.has(mask),
  );
  return [
    ...(values.valueOf(PAY_KIND) === null
      ? []
      : [
          'Entgelt, auch Zulagen und vermögenswirksame Leistungen: bitte von Hand beenden, sonst kann das alte Entgelt neben dem neuen weiterlaufen.',
        ]),
    ...otherKind.map(
      ({ mask, labels }) =>
        `${mask} – ${labels}: gehört nicht zur Beschäftigung in diesem Fragebogen.`,
    ),
    ...(silent.length === 0
      ? []
      : [
          `Leere Felder des Erfassungsblatts und alles, wozu dieser Fragebogen nichts sagt: ${silent.map((mask) => mask.split('|').at(-1)).join(', ')}.`,
        ]),
  ];
}

/** The safety question before the download: the number decides which employee the file changes. */
export function employeeQuestion(
  title: string,
  mandant: string,
  employee: LugImport['employee'],
  mode: EmployeeMode,
  stays: readonly string[] = [],
): string {
  const name = [employee.name, employee.firstName].filter(Boolean).join(', ');
  const source = employee.source === 'form' ? 'aus dem Fragebogen' : 'eingetragen';
  return mode === 'neu'
    ? `Mitarbeiternummer ${employee.number} (${source}): Ist sie in ${title} beim Mandanten ${mandant} noch frei? Die Datei legt ${name || 'diese Person'} unter dieser Nummer neu an.${stays.length === 0 ? '' : ' Laut Fragebogen ändert sich aber ein bestehendes Arbeitsverhältnis: Ist die Person dort schon angelegt, laufen ihre bisherigen Einträge weiter.'}`
    : `Gehört die Mitarbeiternummer ${employee.number} (${source}) in ${title} beim Mandanten ${mandant} zu ${name || 'dieser Person'}${employee.start ? `, Eintritt ${employee.start}` : ''}? Die Datei trägt dort die Angaben des Fragebogens ein.${stays.length === 0 ? '' : ' Sie beendet nichts: Das bisherige Entgelt und andere frühere Einträge bitte danach von Hand prüfen und beenden.'}`;
}

export function buildLugImport(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  mapping: ExportMapping,
  entries: LugEntries,
): LugImport {
  const resolver = resolverFor(questionnaire, definition, mapping, entries.inputs ?? {});
  const { recordState, resolve, applies, rareCase } = resolver;
  // The answers the file or a line about it shows.
  const handled = new Set<FieldId>();

  const sheet: SheetRow[] = [];
  const problems = partsMissing(questionnaire, definition);
  const notes: string[] = [];
  /** Marks the values from this row on as not in the file: they stay on the sheet to be typed. */
  const leaveOut = (from: number) => {
    for (const row of sheet.slice(from)) {
      if (row.value === '' || row.note?.endsWith(NOT_WRITTEN)) continue;
      row.note = row.note === undefined ? NOT_WRITTEN : `${row.note} · ${NOT_WRITTEN}`;
    }
  };
  const doubtful = new Map<string, string>();
  const records: { mask: string; fields: ExportField[]; written: string[]; notes: string[] }[] = [];
  for (const record of mapping.records) {
    const state = recordState(record);
    if (state === 'none') continue;
    if (state !== 'written') {
      for (const field of record.fields) {
        const label = field.label ?? baseName(field.name);
        sheet.push({ mask: record.mask, field: label, value: '', problem: state.conflict });
      }
      const labels = record.fields.map((field) => field.label ?? baseName(field.name)).join(', ');
      problems.push(`${record.mask} – ${labels}: ${state.conflict} – Datensatz nicht übertragen`);
      continue;
    }
    const recordAt = sheet.length;
    const used: ExportField[] = [];
    const written: string[] = [];
    const recordNotes: string[] = [];
    // A value only the Kanzlei knows (blank or an input not filled in) in a single field is a key
    // of the record (e.g. the wage type): without it the record must not be written at all.
    let missingKey: { label: string; input: boolean } | undefined;
    for (const field of record.fields) {
      const fieldAt = sheet.length;
      const subs = subFields(field.name);
      const results = field.values.map((value): Resolved => {
        const result = writable(resolve(value));
        return 'missing' in result && value.optional === true ? { empty: true } : result;
      });
      const label = field.label ?? baseName(field.name);
      const fieldNotes: string[] = [];
      // Companion values (e.g. a valid-from month) do not count when everything else is empty: the
      // field stays out of the file, so the sheet shows them as empty too.
      const core = results.filter((_, i) => field.values[i]?.companion !== true);
      const nothingToWrite = core.every((r) => 'empty' in r);
      if (!nothingToWrite) {
        for (const result of results) {
          if ('from' in result) result.from?.forEach((id) => handled.add(id));
        }
      }
      results.forEach((result, i) => {
        const sub = subs.length > 1 ? `${label} › ${subs[i] ?? ''}` : label;
        const value = field.values[i];
        if ('problem' in result) {
          sheet.push({ mask: record.mask, field: sub, value: '', problem: result.problem });
          problems.push(`${record.mask} – ${sub}: ${result.problem}`);
        } else if ('missing' in result) {
          sheet.push({ mask: record.mask, field: sub, value: '', problem: 'oben eintragen' });
        } else if (value?.blank && value.optional !== true) {
          sheet.push({ mask: record.mask, field: sub, value: '', problem: 'selbst erfassen' });
        } else if ('text' in result && !nothingToWrite) {
          const marks = [
            ...(result.note === undefined ? [] : [result.note]),
            ...(result.check === undefined ? [] : [CHECK_NOTE]),
          ];
          if (result.check) doubtful.set(result.check.id, proposalLine(result.check));
          sheet.push({
            mask: record.mask,
            field: sub,
            value: result.text,
            ...(marks.length === 0 ? {} : { note: marks.join(' · ') }),
          });
          if (result.note !== undefined) fieldNotes.push(`${record.mask} – ${sub}: ${result.note}`);
        } else {
          sheet.push({ mask: record.mask, field: sub, value: '' });
        }
      });
      const missing = results.flatMap((r) => ('missing' in r ? [r.missing] : []));
      if (
        subs.length === 1 &&
        (missing.length > 0 || (field.values[0]?.blank && field.values[0].optional !== true))
      ) {
        missingKey = { label: missing[0] ?? label, input: missing.length > 0 };
        continue;
      }
      if (missing.length > 0) {
        leaveOut(fieldAt);
        problems.push(
          `${record.mask} – ${label}: „${missing.join('“, „')}“ oben eintragen – nicht übertragen`,
        );
        continue;
      }
      // A field is written only complete; a combination with a gap stays out (the sheet shows why).
      if (results.some((r) => 'problem' in r)) {
        leaveOut(fieldAt);
        // The problem names one sub-field; its neighbours (e.g. the tax class) stay out with it.
        if (core.some((r) => 'text' in r)) {
          problems.push(`${record.mask} – ${label}: unvollständig, nicht übertragen`);
        }
        continue;
      }
      if (nothingToWrite) continue;
      const gaps = field.values.flatMap((value, i) => {
        const result = results[i];
        return result && 'empty' in result && value.optional !== true ? [{ value, i }] : [];
      });
      if (gaps.length > 0) {
        leaveOut(fieldAt);
        // Nothing is missing in the questionnaire where only the Kanzlei knows the rest.
        const own = gaps.every(({ value }) => value.blank)
          ? `„${gaps.map(({ i }) => subs[i] ?? label).join('“, „')}“ selbst erfassen –`
          : 'unvollständig,';
        problems.push(`${record.mask} – ${label}: ${own} nicht übertragen`);
        continue;
      }
      used.push(field);
      written.push(...results.map((r) => ('text' in r ? r.text : '')));
      recordNotes.push(...fieldNotes);
    }
    if (missingKey !== undefined) {
      leaveOut(recordAt);
      problems.push(
        missingKey.input
          ? `${record.mask}: „${missingKey.label}“ oben eintragen – Datensatz nicht übertragen`
          : `${record.mask}: „${missingKey.label}“ selbst erfassen – Datensatz nicht übertragen`,
      );
      continue;
    }
    if (used.length > 0) {
      records.push({ mask: record.mask, fields: used, written, notes: recordNotes });
      notes.push(...recordNotes);
    }
  }

  problems.push(...factsLeftOut(definition, resolver, handled));

  const checks = [...(rareCase ? [RARE_CASE] : []), ...doubtful.values()];
  const stays =
    entries.mode === 'vorhanden' || applies(STATES_CHANGE)
      ? leftStanding(mapping, resolver, sheet)
      : [];

  const textOf = (value: ExportValue | undefined) => {
    const result = value === undefined ? { empty: true as const } : resolve(value);
    return 'text' in result ? result.text : '';
  };
  const entered = entries.mitarbeiternummer?.trim() ?? '';
  const fromForm = textOf(mapping.employee.number);
  const employee = {
    number: entered || fromForm,
    source: entered ? ('entered' as const) : fromForm ? ('form' as const) : ('none' as const),
    name: textOf(mapping.employee.name),
    firstName: textOf(mapping.employee.firstName),
    start: textOf(mapping.employee.start),
  };

  const blocking: string[] = [];
  const mandant = entries.mandantennummer?.trim() ?? '';
  if (!/^\d{1,5}$/.test(mandant)) blocking.push('Mandantennummer (1 bis 5 Ziffern) fehlt.');
  if (!/^\d{1,5}$/.test(employee.number))
    blocking.push(NUMBER_MESSAGES[employee.source](employee.number));
  if (entries.mode === undefined) {
    blocking.push('Bitte wählen: Mitarbeiter neu anlegen oder vorhandenen Mitarbeiter ergänzen.');
  }
  for (const problem of neededBy(resolver, mapping)) {
    if (problem.problem !== undefined) {
      blocking.push(`„${problem.input.label}“: ${problem.problem}.`);
    }
  }
  const HEAD = {
    name: 'Familienname',
    firstName: 'Vorname',
    start: 'Eintrittsdatum',
    firstMonth: 'erster abzurechnender Monat',
  } as const;
  const head =
    entries.mode === 'neu'
      ? (Object.keys(HEAD) as (keyof typeof HEAD)[]).map((key) => {
          const result = writable(resolve(mapping.employee[key]));
          if ('problem' in result) {
            blocking.push(
              `${HEAD[key]}: ${result.problem}. Dazu den Mitarbeiter im Lohnprogramm selbst anlegen und hier „vorhandenen Mitarbeiter ergänzen“ wählen.`,
            );
          } else if (!('text' in result)) {
            blocking.push(`Für die Neuanlage fehlt: ${HEAD[key]}.`);
          }
          return 'text' in result ? result.text : '';
        })
      : [];
  if (blocking.length > 0) return { sheet, problems, notes, checks, stays, blocking, employee };
  const confirm = employeeQuestion(mapping.title, mandant, employee, entries.mode ?? 'neu', stays);

  const idOf = (special: string) => special.split(';')[0]?.trim() ?? '';
  const lines = [
    '[Allgemein]',
    'Ziel=LuG',
    `VersionImportDatei=${mapping.importVersion}`,
    'Protokollart=lang',
    'Kommentarzeichen=#',
    'Feldtrennzeichen=;',
    'Zahlenkomma=,',
    'Stringbegrenzer="',
    'Kombifeldbegrenzer=(',
    'Datumsformat=TT.MM.JJJJ',
    '',
    '[Satzbeschreibung]',
    mapping.special.mandantSel,
    mapping.special.mitarbeiterSel,
    mapping.special.mitarbeiterNeu,
    ...records.map(
      (record, i) => `${1000 + i};${record.mask};${record.fields.map((f) => f.name).join(';')}`,
    ),
    '',
    '[Mandant]',
    `${idOf(mapping.special.mandantSel)};${mandant}`,
    '',
    // A new employee is created in a section of its own, then selected like an existing one.
    ...(entries.mode === 'neu'
      ? [
          '[Mitarbeiter]',
          `${idOf(mapping.special.mitarbeiterNeu)};${[employee.number, ...head].join(';')}`,
          '',
        ]
      : []),
    '[Mitarbeiter]',
    `${idOf(mapping.special.mitarbeiterSel)};${employee.number}`,
    ...records.map((record, i) => `${1000 + i};${record.written.join(';')}`),
    '',
  ];
  return {
    text: lines.join('\r\n'),
    sheet,
    problems,
    notes,
    checks,
    stays,
    blocking,
    employee,
    confirm,
  };
}
