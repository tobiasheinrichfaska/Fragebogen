// The interview: one step at a time, generated from the form definition (no AI, no network).
// Notices come first (inform before asking), then the role's available questions in form order —
// a follow-up appears at its place there once an earlier answer opens it, a conditional notice right
// after the last asked question it depends on (one whose answers are fixed by another role stays in
// front) — and finally the summary before signing. The steps are recomputed after every answer; the UI
// only keeps the current step's key.
// Answers that no longer apply stay in the draft (they come back if the condition holds again)
// and are only dropped at signing; the summary lists them so this never happens unseen.
import { dateOrderProblems, type DateOrderProblem } from './dateOrder';
import { fieldDependencies, followUpLevels } from './dependencies';
import { birthDateInSvNumber, formatGermanDate } from './dates';
import { editValue, placeholderIds, suggestedText } from './display';
import {
  activeInfoBlocks,
  describeFieldRulesIn,
  fieldsAndColumnsById,
  fieldsById,
  fieldStates,
  infoBlockFields,
  visibility,
  type PartData,
} from './form';
import { isPlainObject } from './jcs';
import { isUnanswered } from './payrollTable';
import type {
  FieldDefinition,
  FieldId,
  FieldValue,
  FormDefinition,
  IsoDate,
  Part,
  RoleId,
} from './model';
import { describeValidity, outsideValidity } from './validity';

export type QuestionState = 'answered' | 'deferred' | 'open';

export type InterviewStep =
  | { kind: 'notice'; key: string; infoBlockId: string }
  | {
      kind: 'question';
      key: string;
      fieldId: FieldId;
      sectionId: string;
      /** 0 = follows no question asked here; n = follows one of level n-1 (follow-up mark). */
      level: number;
      required: boolean;
      state: QuestionState;
      /** A further page of a table (`FieldDefinition.pages`); the first page has none. */
      page?: string;
      /** The page it shares with others (`FormDefinition.jointPages`): one screen, one "Weiter". */
      joint?: string;
    }
  | { kind: 'summary'; key: 'summary' };

/** What the interview reads of a draft. */
export interface DraftView {
  data: PartData;
  deferred?: Part['deferred'];
  /** The form's own preselections still standing (`Part.preset`). */
  preset?: Part['preset'];
}

/** The questions on the screen with this one, itself included (`FormDefinition.jointPages`). */
export function fieldsOnPage(definition: FormDefinition, fieldId: FieldId): readonly FieldId[] {
  return definition.jointPages?.find((page) => page.fields.includes(fieldId))?.fields ?? [fieldId];
}

/** Whether two steps are shown together. */
export const onSamePage = (a: InterviewStep | undefined, b: InterviewStep): boolean =>
  a !== undefined &&
  (a.key === b.key ||
    (a.kind === 'question' &&
      b.kind === 'question' &&
      a.joint !== undefined &&
      a.joint === b.joint));

/** What names the screen of a step: the joint page, else the step. */
export const screenKey = (step: InterviewStep): string =>
  step.kind === 'question' && step.joint !== undefined ? `joint:${step.joint}` : step.key;

/**
 * `fixed`: fields another role decided (fromRole) — they are not asked; the summary shows them.
 * A field that is only taken over (`fromRole.onlyTaken`) is never asked.
 */
export function interviewSteps(
  definition: FormDefinition,
  role: RoleId,
  draft: DraftView,
  fixed: ReadonlySet<FieldId> = new Set(),
): InterviewStep[] {
  const states = fieldStates(definition, role, draft.data);
  const deferred = new Set(draft.deferred ?? []);
  const isAsked = (field: FieldDefinition) =>
    field.role === role &&
    states.get(field.id)?.visible === true &&
    !fixed.has(field.id) &&
    field.fromRole?.onlyTaken !== true;
  const levels = followUpLevels(
    fieldDependencies(definition),
    new Set(definition.sections.flatMap((s) => s.fields.filter(isAsked).map((field) => field.id))),
  );
  const jointOf = new Map(
    (definition.jointPages ?? []).flatMap((page) => page.fields.map((id) => [id, page.id])),
  );
  const questions: InterviewStep[] = definition.sections.flatMap((section) =>
    section.fields.filter(isAsked).flatMap((field): InterviewStep[] => {
      const level = levels.get(field.id) ?? 0;
      const joint = jointOf.get(field.id);
      return [
        {
          kind: 'question',
          key: `question:${field.id}`,
          fieldId: field.id,
          sectionId: section.id,
          level,
          required: states.get(field.id)?.required === true,
          state: questionState(draft, deferred, field.id),
          ...(joint === undefined ? {} : { joint }),
        },
        ...pageSteps(field, draft.data[field.id], section.id, level),
      ];
    }),
  );
  // A conditional notice follows the last asked question its condition reads; -1 = in front.
  const anchorOf = (fieldIds: readonly FieldId[]): number =>
    questions.reduce(
      (last, step, i) => (step.kind === 'question' && fieldIds.includes(step.fieldId) ? i : last),
      -1,
    );
  const placed = activeInfoBlocks(definition, role, draft.data).map((block) => ({
    anchor: anchorOf(infoBlockFields(block)),
    step: { kind: 'notice', key: `notice:${block.id}`, infoBlockId: block.id } as InterviewStep,
  }));
  const after = (anchor: number) =>
    placed.filter((notice) => notice.anchor === anchor).map((notice) => notice.step);
  return [
    ...after(-1),
    ...questions.flatMap((step, i) => [step, ...after(i)]),
    { kind: 'summary', key: 'summary' },
  ];
}

/** The rows of a table answer; anything else has none. */
export function tableRows(value: FieldValue | undefined): Record<string, FieldValue>[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => (isPlainObject(row) ? [row as Record<string, FieldValue>] : []));
}

/** Steps of a table's further pages — only once the first page has rows. */
function pageSteps(
  field: FieldDefinition,
  value: FieldValue | undefined,
  sectionId: string,
  level: number,
): InterviewStep[] {
  const rows = tableRows(value);
  if (rows.length === 0) return [];
  return (field.pages ?? []).map((page) => {
    const columns = (field.columns ?? []).filter((column) => page.columns.includes(column.id));
    const filled = rows.some((row) => columns.some((column) => (row[column.id] ?? null) !== null));
    return {
      kind: 'question',
      key: `question:${field.id}:${page.id}`,
      fieldId: field.id,
      sectionId,
      level,
      required: columns.some((column) => column.required),
      state: filled ? 'answered' : 'open',
      page: page.id,
    };
  });
}

/** The columns asked on a page of a table; without a page, those of the first page. */
export function pageColumns(field: FieldDefinition, page?: string): FieldDefinition[] {
  const columns = field.columns ?? [];
  if (page !== undefined) {
    const named = field.pages?.find((candidate) => candidate.id === page)?.columns ?? [];
    return columns.filter((column) => named.includes(column.id));
  }
  const elsewhere = new Set((field.pages ?? []).flatMap((candidate) => candidate.columns));
  return columns.filter((column) => !elsewhere.has(column.id));
}

function questionState(
  draft: DraftView,
  deferred: ReadonlySet<FieldId>,
  id: FieldId,
): QuestionState {
  if (!isUnanswered(draft.data[id])) return 'answered';
  return deferred.has(id) ? 'deferred' : 'open';
}

/**
 * The step after `key` in the freshly computed steps. If `key` vanished (its condition no longer
 * holds), the interview continues with the first step that follows it in form order.
 */
export function stepAfter(
  steps: readonly InterviewStep[],
  key: string,
  previousSteps: readonly InterviewStep[] = steps,
): InterviewStep | undefined {
  const index = steps.findIndex((step) => step.key === key);
  if (index >= 0) return steps.slice(index + 1).find((step) => !onSamePage(steps[index], step));
  const previous = previousSteps.findIndex((step) => step.key === key);
  for (let i = previous - 1; i >= 0; i--) {
    const at = steps.findIndex((step) => step.key === previousSteps[i]?.key);
    if (at >= 0) return steps[at + 1];
  }
  return steps[0];
}

export function stepBefore(
  steps: readonly InterviewStep[],
  key: string,
): InterviewStep | undefined {
  const current = steps.find((step) => step.key === key);
  const index = steps.findIndex((step) => onSamePage(current, step));
  const before = index > 0 ? steps[index - 1] : undefined;
  return before && steps.find((step) => onSamePage(before, step));
}

/**
 * Whether nobody has given this question an answer: it has none, or only a preselected one that was
 * never on the screen (`unseen`; Tobias 2026-12-26: such a value counted as entered).
 */
const lacksAnswer = (step: InterviewStep, unseen: ReadonlySet<FieldId>): boolean =>
  step.kind === 'question' && (step.state !== 'answered' || unseen.has(step.fieldId));

/**
 * "Zur nächsten fehlenden Angabe" while revising: the next question after `key` without an answer
 * — voluntary ones and those put back with "Vorerst überspringen" included (Tobias 2026-10-30), and
 * the preselected ones nobody has seen — else the summary.
 */
export function nextMissingStep(
  steps: readonly InterviewStep[],
  key: string,
  unseen: ReadonlySet<FieldId> = new Set(),
): InterviewStep {
  const from = steps.findIndex((step) => step.key === key);
  const missing = steps
    .slice(from + 1)
    .find((step) => lacksAnswer(step, unseen) && !onSamePage(steps[from], step));
  return missing ?? steps[steps.length - 1] ?? { kind: 'summary', key: 'summary' };
}

/**
 * While catching up from the summary (Tobias 2026-11-01: "beim Nachholen fehlt 'Weiter zum nächsten
 * fehlenden Feld'"): the next question without an answer (as in `nextMissingStep`) or notice not yet
 * confirmed (`unconfirmed`, test report 2026-11-06) after `key`, else one before it — the summary only
 * when nothing else is missing.
 */
export function missingStepAround(
  steps: readonly InterviewStep[],
  key: string,
  unconfirmed: ReadonlySet<string> = new Set(),
  unseen: ReadonlySet<FieldId> = new Set(),
): InterviewStep {
  const from = steps.findIndex((step) => step.key === key);
  const missing = (step: InterviewStep) =>
    step.key !== key &&
    !onSamePage(steps[from], step) &&
    (lacksAnswer(step, unseen) || (step.kind === 'notice' && unconfirmed.has(step.infoBlockId)));
  return (
    steps.slice(from + 1).find(missing) ??
    steps.slice(0, Math.max(from, 0)).find(missing) ??
    steps[steps.length - 1] ?? { kind: 'summary', key: 'summary' }
  );
}

/**
 * The step after `key` while changing an answer from the summary: the follow-ups without an answer, or
 * preselected and never seen (`unseen`), that the changed answers (`edited`: the first one and those
 * gone back to with "Zurück") opened, directly or through other follow-ups — then back to the summary
 * instead of walking through every later question again. A table's further pages belong to the change
 * and follow its first page, answered or not: a new row has nothing there yet, and the summary has one
 * "ändern" for the whole table (audit 2026-12-24).
 */
export function stepAfterEdit(
  definition: FormDefinition,
  steps: readonly InterviewStep[],
  key: string,
  edited: readonly FieldId[],
  unseen: ReadonlySet<FieldId> = new Set(),
): InterviewStep {
  const dependencies = fieldDependencies(definition);
  const opened = new Set<FieldId>();
  const collect = (id: FieldId) => {
    for (const child of dependencies.get(id)?.enables ?? []) {
      if (opened.has(child)) continue;
      opened.add(child);
      collect(child);
    }
  };
  edited.forEach(collect);
  const from = steps.findIndex((step) => step.key === key);
  const current = steps[from];
  const table =
    current?.kind === 'question' && edited.includes(current.fieldId) ? current.fieldId : undefined;
  const next = steps
    .slice(from + 1)
    .find(
      (step) =>
        step.kind === 'question' &&
        (((step.state === 'open' || unseen.has(step.fieldId)) && opened.has(step.fieldId)) ||
          (step.fieldId === table && step.page !== undefined)),
    );
  return next ?? steps[steps.length - 1] ?? { kind: 'summary', key: 'summary' };
}

/** A date's proposal as typed: today, or the birth date in an answered Versicherungsnummer. */
function proposedDate(
  template: string,
  shown: (id: string) => FieldValue | undefined,
  today: IsoDate,
): string | undefined {
  if (template === 'today') return formatGermanDate(today);
  const number = shown(placeholderIds(template)[0] ?? '');
  const date = typeof number === 'string' ? birthDateInSvNumber(number, today) : undefined;
  return date === undefined ? undefined : formatGermanDate(date);
}

/**
 * What a question's input box shows first: the answer as typed, or — never answered, not even left
 * empty on purpose (null) — the field's `suggestedText`: the first template whose placeholders all
 * hold a visible answer; for a date `today` or the birth date in the Versicherungsnummer named.
 */
export function initialInput(
  definition: FormDefinition,
  field: FieldDefinition,
  data: PartData,
  today: IsoDate,
): { text: string; suggested: boolean } {
  const value = data[field.id];
  if (value === undefined && field.suggestedText !== undefined) {
    const fields = fieldsById(definition);
    const visible = visibility(definition, field.role, data);
    const shown = (id: string) => (visible.get(id) === true ? data[id] : undefined);
    for (const template of [field.suggestedText].flat()) {
      const text =
        field.type === 'date'
          ? proposedDate(template, shown, today)
          : suggestedText(template, (id) => fields.get(id), shown);
      if (text !== undefined) return { text, suggested: true };
    }
  }
  return { text: editValue(field, value), suggested: false };
}

/**
 * Where to continue, e.g. after loading an interim state: the first open question or notice not
 * confirmed yet (`unconfirmed`), else the summary. Notices count since the audit of 2026-11-14:
 * a page before the first open question was passed over — the symptom of the bug of 2026-11-12.
 * For the same reason the preselected questions right before it (`preselected`) come again where nobody
 * knows whether they were seen: a draft from a file does not say so (audit 2026-12-25). An answer or a
 * skipped question ends the run; it was reached by passing those before it. `unseen` names the
 * preselected questions known to be unseen, wherever they stand before the open one.
 */
export function resumeStep(
  steps: readonly InterviewStep[],
  unconfirmed: ReadonlySet<string> = new Set(),
  preselected: ReadonlySet<FieldId> = new Set(),
  unseen: ReadonlySet<FieldId> = new Set(),
): InterviewStep {
  const open = steps.findIndex(
    (step) =>
      (step.kind === 'question' && step.state === 'open') ||
      (step.kind === 'notice' && unconfirmed.has(step.infoBlockId)),
  );
  const end = open < 0 ? steps.length - 1 : open;
  const passedOver = steps
    .slice(0, Math.max(end, 0))
    .find((step) => step.kind === 'question' && unseen.has(step.fieldId));
  if (passedOver) return passedOver;
  let resumed = steps[end];
  for (let i = end - 1; i >= 0; i--) {
    const step = steps[i];
    if (step?.kind === 'notice') continue;
    if (step?.kind !== 'question' || !preselected.has(step.fieldId)) break;
    resumed = step;
  }
  return resumed ?? { kind: 'summary', key: 'summary' };
}

export interface InterviewProgress {
  answered: number;
  deferred: number;
  open: number;
  /** Questions available right now; follow-ups can still be added. */
  total: number;
}

export function interviewProgress(steps: readonly InterviewStep[]): InterviewProgress {
  const progress = { answered: 0, deferred: 0, open: 0, total: 0 };
  for (const step of steps) {
    if (step.kind !== 'question') continue;
    progress[step.state] += 1;
    progress.total += 1;
  }
  return progress;
}

/**
 * The progress line above every step. Once nothing is missing it says so — "36 von etwa 41" read
 * like open questions in a complete summary (Chrome evaluation 2026-11-13, B18).
 */
export function progressLine(progress: InterviewProgress, complete: boolean): string {
  if (complete) return 'alle nötigen Angaben vorhanden';
  const questions = progress.total === 1 ? 'Frage' : 'Fragen';
  // „übersprungen“ like the button „Vorerst überspringen“ (part 3 B21).
  const deferred = progress.deferred > 0 ? ` · ${progress.deferred} übersprungen` : '';
  return `${progress.answered} von etwa ${progress.total} ${questions} beantwortet${deferred}`;
}

export interface InterviewSummary {
  /** Required, available and unanswered — deferred or not; signing is refused until answered. */
  missingRequired: FieldId[];
  /** Available questions put back with "Vorerst überspringen" (optional ones included). */
  deferred: FieldId[];
  /** Answers kept in the draft whose condition no longer holds — they are not signed. */
  inactive: { fieldId: FieldId; reason: string }[];
  /** Notices of the role not yet confirmed. */
  missingNotices: string[];
  /** Two dates on the wrong side of each other (dateOrder.ts); signing is refused until they fit. */
  dateOrder: DateOrderProblem[];
  /**
   * The reference date this role states lies outside the form version's validity, as people read
   * it, with the validity — signing is refused until it fits.
   */
  outsideValidity?: { value: string; validity: string };
  /** Special cases the form is not made for (exclusions); signing is refused while one holds. */
  outOfScope?: string[];
  readyToSign: boolean;
}

export function interviewSummary(
  definition: FormDefinition,
  role: RoleId,
  draft: DraftView,
  acknowledged: readonly string[],
  fixed: ReadonlySet<FieldId> = new Set(),
): InterviewSummary {
  const states = fieldStates(definition, role, draft.data);
  const fields = definition.sections.flatMap((section) => section.fields);
  const missingRequired = [...states].filter(([, state]) => state.missing).map(([id]) => id);
  const deferred = (draft.deferred ?? []).filter((id) => states.get(id)?.visible === true);
  const lookup = fieldsAndColumnsById(definition);
  const inactive = fields
    .filter(
      (field) =>
        field.role === role &&
        !fixed.has(field.id) &&
        states.get(field.id)?.visible === false &&
        // Nobody gave it: the form's preselection of a question not asked here
        draft.preset?.[field.id] !== 'initial' &&
        !isUnanswered(draft.data[field.id]),
    )
    .map((field) => ({ fieldId: field.id, reason: describeFieldRulesIn(lookup, field).input }));
  const outside = outsideValidity(definition, role, draft.data);
  const missingNotices = activeInfoBlocks(definition, role, draft.data)
    .map((block) => block.id)
    .filter((id) => !acknowledged.includes(id));
  const dateOrder = dateOrderProblems(definition, role, draft.data);
  return {
    missingRequired,
    deferred,
    inactive,
    missingNotices,
    dateOrder,
    ...(outside === undefined
      ? {}
      : { outsideValidity: { value: outside, validity: describeValidity(definition) ?? '' } }),
    readyToSign:
      missingRequired.length === 0 &&
      missingNotices.length === 0 &&
      dateOrder.length === 0 &&
      outside === undefined,
  };
}
