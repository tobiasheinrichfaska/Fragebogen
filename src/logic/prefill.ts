// Taking answers over from another questionnaire (Tobias, 2026-10-30): a Sofortmeldung fills the
// Personalfragebogen, last month's payroll report fills the new one. The same field id means the
// same thing across forms (definition rule within a form, workspace convention across forms), so
// values move by id — only when the type matches, only into fields without an answer (empty or
// preselected), never for fields marked `carryOver: false` nor for a day proposed as today. They go
// through setValue in form order, so a follow-up is filled only when its condition holds, and every
// value that cannot be taken over is reported with its reason. What other roles' sealed parts decide
// (fromRole) is copied in first, so it opens its follow-ups here as in the interview.
import { evaluateCondition } from './conditions';
import { addMonths, isIsoMonth } from './dates';
import {
  fieldLabelIn,
  fieldsById,
  fieldsOfRole,
  infoBlocksOfRole,
  noticeHash,
  proposedAsToday,
  roleLabel,
} from './form';
import type { RegisteredForm } from './formRegistry';
import type {
  FieldDefinition,
  FieldId,
  FieldValue,
  FormDefinition,
  Questionnaire,
  RoleId,
} from './model';
import { ROW_ID_KEY } from './normalize';
import {
  columnsLeftOut,
  DEFAULT_COLUMNS,
  isUnanswered,
  joinColumns,
  nextMonthPayroll,
  readPayroll,
  storedPayroll,
} from './payrollTable';
import {
  adoptFromOtherRoles,
  adoptionNotes,
  currentPart,
  endPreset,
  latestSealed,
  presetOf,
  setValue,
  startPart,
  TRANSITION_MESSAGES,
  withAcknowledged,
} from './questionnaire';
import { roleRequirement } from './requirements';
import { canonicalize, isPlainObject } from './jcs';

export interface PrefillReport {
  role: RoleId;
  /** Fields filled from the other questionnaire. */
  applied: FieldId[];
  /** Fields that already had an answer here; it is kept. */
  kept: FieldId[];
  /** Values the form refused, with the German reason. */
  skipped: { fieldId: FieldId; reason: string }[];
  /** Notices of last month's report with the same text — confirmed here, too (`goesOnMonthly`). */
  notices: string[];
  /** Set when a part that only prefills was begun: nobody needs it, but open it blocks the PDF. */
  prefillBegun?: true;
  /**
   * Answers left out because the role gets no draft: this questionnaire does not need it, or that is
   * still open (its condition rests on a part not sealed yet).
   */
  leftOut?: { fields: FieldId[]; reason: 'notNeeded' | 'undecided' };
  /** Wage types of the table here that the one taken over has no room for, as German text. */
  columnsLeft?: string;
  /** Values here that another role's sealed part replaced or withdrew, as German text. */
  decided?: string[];
  /** Set when the role was not touched at all, e.g. because its part is already sealed. */
  untouched?: string;
}

/** The value as taken over: a `nextMonth` month moves on by one month. */
function carried(field: FieldDefinition, value: FieldValue): FieldValue {
  return field.carryOver === 'nextMonth' && typeof value === 'string' && isIsoMonth(value)
    ? addMonths(value, 1)
    : value;
}

/**
 * A table's rows restricted to the target's columns; columns marked carryOver: false stay empty.
 * With `carryRowsIf` only the rows meeting it are taken over (e.g. absences that continue).
 */
function tableValue(
  source: FieldDefinition,
  target: FieldDefinition,
  value: FieldValue,
): FieldValue {
  if (!Array.isArray(value)) return null;
  const sourceColumns = new Map((source.columns ?? []).map((column) => [column.id, column]));
  // A column filled from last month (carryFrom) takes the other column's value of the old row.
  const from = (column: FieldDefinition) => column.carryFrom ?? column.id;
  const columns = (target.columns ?? []).filter(
    (column) => column.carryOver !== false && sourceColumns.get(from(column))?.type === column.type,
  );
  const rows = value.flatMap((row) => {
    if (!isPlainObject(row)) return [];
    const rowValue = (id: string) => (row[id] as FieldValue | undefined) ?? null;
    if (target.carryRowsIf && !evaluateCondition(target.carryRowsIf, rowValue)) return [];
    const cells: Record<string, FieldValue> = { [ROW_ID_KEY]: row[ROW_ID_KEY] ?? null };
    for (const column of columns)
      cells[column.id] = carried(column, (row[from(column)] as FieldValue | undefined) ?? null);
    return columns.some((column) => cells[column.id] !== null) ? [cells] : [];
  });
  return rows.length === 0 ? null : rows;
}

/** An answer of the other file as this field takes it. */
function takenOver(origin: FieldDefinition, field: FieldDefinition, value: FieldValue): FieldValue {
  if (field.type === 'repeatGroup') return tableValue(origin, field, value);
  return field.type === 'payrollTable' ? nextMonthPayroll(value) : carried(field, value);
}

/** The table taken over with the wage types this one already has, from the link or typed. */
function withOwnColumns(taken: FieldValue, present: FieldValue, fromLink: boolean) {
  const usual = new Set(DEFAULT_COLUMNS.map((column) => canonicalize({ ...column })));
  const own = readPayroll(present).columns.filter(
    // The columns every table begins with say nothing unless the link gave them.
    (column) => fromLink || !usual.has(canonicalize({ ...column })),
  );
  const table = readPayroll(taken);
  const { columns, left } = joinColumns(table.columns, own);
  return { value: storedPayroll({ ...table, columns }), left: columnsLeftOut(left) };
}

/**
 * A report that goes on from month to month: only there a confirmed notice stays confirmed. In every
 * other form a new questionnaire is a new case — this year's returns, another employer, a new
 * mandate —, and its notices speak of that case (audit 2026-12-26: last year's consent and a former
 * employer's paper notice were sealed as confirmed unseen).
 */
const goesOnMonthly = (definition: FormDefinition): boolean =>
  definition.sections.some((section) =>
    section.fields.some((field) => field.carryOver === 'nextMonth'),
  );

/** The yes/no field whose "Ja" alone opens a table (`showIf: { field, equals: true }`). */
function gateOf(field: FieldDefinition, form: RegisteredForm): FieldId | undefined {
  const condition = field.showIf;
  if (field.type !== 'repeatGroup' || !condition || !('field' in condition)) return undefined;
  if (!('equals' in condition) || condition.equals !== true) return undefined;
  const gate = fieldsById(form.definition).get(condition.field);
  return gate?.type === 'boolean' && gate.role === field.role ? gate.id : undefined;
}

/**
 * Fills the roles of `target` from the latest version (sealed, else draft) of the same roles in
 * `source`. A role without a part gets a new draft; a role whose part is already sealed is left
 * alone. A conditional role gets one only when it is needed (Tobias 2026-12-25): a draft of a part
 * nobody has to fill in blocks the PDF. As long as that is undecided, its answers are left out, too, and
 * the report asks to take the file over again once the part is needed.
 */
export function prefillFrom(
  target: Questionnaire,
  targetForm: RegisteredForm,
  source: Questionnaire,
  sourceForm: RegisteredForm,
): { questionnaire: Questionnaire; reports: PrefillReport[] } {
  const sourceFields = fieldsById(sourceForm.definition);
  let q = target;
  const reports: PrefillReport[] = [];
  for (const role of targetForm.definition.roles) {
    const from = latestSealed(source, role.id) ?? currentPart(source, role.id);
    if (!from) continue;
    const report: PrefillReport = {
      role: role.id,
      applied: [],
      kept: [],
      skipped: [],
      notices: [],
    };
    reports.push(report);
    const existing = currentPart(q, role.id);
    if (existing && existing.status !== 'draft') {
      report.untouched = 'Dieser Teil ist hier schon abgeschlossen; es wurde nichts übernommen.';
      continue;
    }
    const before = q;
    if (!existing) {
      const started = startPart(q, targetForm, role.id);
      if (!started.ok) {
        report.untouched = TRANSITION_MESSAGES[started.code];
        continue;
      }
      q = started.questionnaire;
    }
    const adoption = adoptFromOtherRoles(q, targetForm, role.id);
    q = adoption.questionnaire;
    for (const field of fieldsOfRole(targetForm.definition, role.id)) {
      const origin = sourceFields.get(field.id);
      const value = from.data[field.id];
      if (
        field.carryOver === false ||
        // Never asked: it holds only what the other role's part gives, never another file's value.
        field.fromRole?.onlyTaken === true ||
        // A day proposed as today (the date of signing) belongs to this questionnaire: the other
        // file's day would hide the proposal and the question (audit 2026-12-24).
        proposedAsToday(field) ||
        !origin ||
        origin.role !== role.id ||
        origin.type !== field.type ||
        value === undefined ||
        value === null
      ) {
        continue;
      }
      // Only answers travel: a preselection in a draft of the other file is none (Part.preset).
      if (presetOf(from, field.id) !== undefined) continue;
      const draft = currentPart(q, role.id);
      const present = draft?.data[field.id] ?? null;
      // A preselection is not an answer yet: the other file's answer replaces it — or, where it is
      // the same, makes it one. An answer is kept, even one equal to the form's preselection.
      const preset = presetOf(draft, field.id);
      if (!isUnanswered(present) && preset === undefined) {
        report.kept.push(field.id);
        continue;
      }
      if (present !== null && canonicalize(present) === canonicalize(value)) {
        q = endPreset(q, role.id, field.id);
        // Copied in just now, the field did not hold it before: this answer is taken over.
        if (adoption.adopted.includes(field.id)) report.applied.push(field.id);
        continue;
      }
      const carriedOver = takenOver(origin, field, value);
      if (carriedOver === null) continue;
      const joined =
        field.type === 'payrollTable' && present !== null
          ? withOwnColumns(carriedOver, present, preset === 'link')
          : undefined;
      if (joined?.left !== undefined) report.columnsLeft = joined.left;
      const taken = joined?.value ?? carriedOver;
      let result = setValue(q, targetForm, role.id, field.id, taken);
      // Rows taken over answer the yes/no question that opens their table: continuing absences
      // mean there are absences this month, too.
      const gate = gateOf(field, targetForm);
      if (!result.ok && result.code === 'fieldNotAvailable' && gate !== undefined) {
        const opened =
          (currentPart(q, role.id)?.data[gate] ?? null) === null
            ? setValue(q, targetForm, role.id, gate, true)
            : undefined;
        if (opened?.ok) {
          const retry = setValue(opened.questionnaire, targetForm, role.id, field.id, taken);
          if (retry.ok) report.applied.push(gate);
          result = retry;
        }
      }
      if (result.ok) {
        q = result.questionnaire;
        report.applied.push(field.id);
      } else {
        report.skipped.push({ fieldId: field.id, reason: TRANSITION_MESSAGES[result.code] });
      }
    }
    // In a monthly report a notice confirmed once stays confirmed while its text is the same (Tobias
    // 2026-11-01: "ein einmaliges Bestätigen sollte dauerhaft wirken"): the seal names each
    // confirmed text by hash.
    const confirmed = new Set(
      (goesOnMonthly(targetForm.definition) ? (from.seal?.payload.acknowledgements ?? []) : []).map(
        (ack) => `${ack.infoBlockId} ${ack.textHash}`,
      ),
    );
    report.notices = infoBlocksOfRole(targetForm.definition, role.id)
      .filter((block) => confirmed.has(`${block.id} ${noticeHash(block)}`))
      .map((block) => block.id);
    if (report.notices.length > 0) {
      const draft = currentPart(q, role.id);
      q = withAcknowledged(q, role.id, [...(draft?.acknowledged ?? []), ...report.notices]);
    }
    const requirement = roleRequirement(targetForm.definition, before, role);
    if (!existing && !requirement.required) {
      q = before;
      const fields = [...report.applied, ...report.skipped.map((skip) => skip.fieldId)];
      report.applied = [];
      report.skipped = [];
      report.notices = [];
      if (fields.length > 0) {
        report.leftOut = {
          fields,
          reason: requirement.reason === 'pending' ? 'undecided' : 'notNeeded',
        };
      }
      continue;
    }
    // Nothing to take over: no empty draft is left behind for this role, and a draft begun before
    // stays as it is — entering it copies in the other roles' decisions and names them.
    if (
      existing
        ? q === adoption.questionnaire
        : report.applied.length === 0 && report.notices.length === 0
    ) {
      q = before;
      continue;
    }
    if (!existing && role.prefills === true) report.prefillBegun = true;
    const decided = adoptionNotes(
      adoption,
      targetForm.definition,
      role.id,
      currentPart(q, role.id)?.data,
    );
    if (decided.length > 0) report.decided = decided;
  }
  return { questionnaire: q, reports };
}

/** The report as people read it: one line per role, every value not taken over with its reason. */
export function describePrefill(
  reports: readonly PrefillReport[],
  definition: FormDefinition,
): { applied: number; lines: string[] } {
  const fields = fieldsById(definition);
  const label = (id: FieldId) => fieldLabelIn(fields, id);
  const lines: string[] = [];
  for (const report of reports) {
    const role = roleLabel(definition, report.role);
    if (report.untouched !== undefined) {
      lines.push(`${role}: ${report.untouched}`);
      continue;
    }
    if (report.leftOut !== undefined) {
      const names = report.leftOut.fields.map(label).join(', ');
      lines.push(
        report.leftOut.reason === 'notNeeded'
          ? `${role}: nicht übernommen (${names}), weil dieser Teil hier nicht nötig ist.`
          : `${role}: nicht übernommen (${names}), weil noch nicht feststeht, ob dieser Teil nötig ist. Wird er nötig, übernehmen Sie die Datei bitte noch einmal.`,
      );
      continue;
    }
    const counts = [
      `${report.applied.length} ${report.applied.length === 1 ? 'Angabe' : 'Angaben'} übernommen`,
      ...(report.notices.length > 0
        ? [
            `${report.notices.length} ${report.notices.length === 1 ? 'Hinweis' : 'Hinweise'} schon bestätigt`,
          ]
        : []),
      ...(report.kept.length > 0
        ? [`${report.kept.length} vorhandene behalten (${report.kept.map(label).join(', ')})`]
        : []),
    ];
    const begun =
      report.prefillBegun === true
        ? ' Dieser Teil ist jetzt begonnen. Solange dieser Entwurf offen ist, gibt es keine PDF: Schließen Sie ihn ab, oder verwerfen Sie ihn in der Übersicht.'
        : '';
    lines.push(`${role}: ${counts.join(', ')}.${begun}`);
    for (const skip of report.skipped) {
      lines.push(`${role} – „${label(skip.fieldId)}“ nicht übernommen: ${skip.reason}`);
    }
    if (report.columnsLeft !== undefined) lines.push(`${role}: ${report.columnsLeft}`);
    lines.push(...(report.decided ?? []).map((note) => `${role}: ${note}`));
  }
  return { applied: reports.reduce((sum, r) => sum + r.applied.length, 0), lines };
}
