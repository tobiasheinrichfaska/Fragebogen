// Interview step for a table (repeat group): one small card per row ("Kind 1", "Kind 2", …), add
// and remove rows, every cell typed like a normal answer. "Weiter" checks the whole table first and
// points at the cell that is wrong; required cells must be filled or the row removed. A further page
// of the table (Tobias 2026-11-01: Urlaub und Krankheit je Person) shows its own columns for the rows
// of the first page and adds or removes none; a column whose row condition does not hold is not
// shown, and last month's value (carryFrom) is shown, never typed.
import { useEffect, useRef, useState } from 'react';
import { displayValue, editValue, rowName, titleColumns } from '../logic/display';
import { pageColumns, type InterviewStep } from '../logic/interview';
import { issueMessage } from '../logic/issues';
import type { FieldDefinition, FieldValue } from '../logic/model';
import {
  canAddRow,
  columnShown,
  maxRowsOf,
  missingCells,
  nextRowId,
  normalizeFieldValue,
  normalizeRows,
  ROW_ID_KEY,
} from '../logic/normalize';
import { currentPart } from '../logic/questionnaire';
import {
  answer,
  deferEmptied,
  nextChoice,
  nextStep,
  previousStep,
  skipToMissing,
  type Session,
} from '../logic/session';
import { Card, Explainer, PassedOver } from './common';
import { isTextLike, rowAfterRemoval, suggestionOptions } from './fieldKinds';
import { FieldInput } from './FieldInput';
import { usePendingCommit, useTyped, type PendingRef } from './pendingCommit';
import { contentMoved } from './strayClicks';

interface Row {
  rowId: string;
  cells: Record<string, unknown>;
}

interface Props {
  session: Session;
  field: FieldDefinition;
  step: Extract<InterviewStep, { kind: 'question' }>;
  /** The interview's steps, computed once per render of the screen (stepsFor). */
  steps: readonly InterviewStep[];
  onSession: (session: Session) => void;
  /** The warnings of an answer taken over (none: a message of an earlier answer goes). */
  onWarnings: (session: Session, warnings: readonly string[]) => void;
  /** Whether rows were changed here and not taken over yet. */
  onTyped: (typed: boolean) => void;
  /** Where the screen's links find the table's commit (B1). */
  pending?: PendingRef;
}

function rowsOf(field: FieldDefinition, value: FieldValue | undefined): Row[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return [];
    const cells = Object.fromEntries(
      (field.columns ?? []).map((column) => [
        column.id,
        isTextLike(column) ? editValue(column, row[column.id]) : (row[column.id] ?? null),
      ]),
    );
    return [{ rowId: String(row[ROW_ID_KEY]), cells }];
  });
}

/** A cell as stored, for row conditions and read-only display (typed text normalised). */
function storedCell(column: FieldDefinition, cell: unknown): FieldValue {
  if (typeof cell === 'string' && cell.trim() === '') return null;
  const checked = normalizeFieldValue(column, cell ?? null);
  return checked.ok ? checked.value : null;
}

function storedCells(field: FieldDefinition, row: Row): Record<string, FieldValue> {
  return Object.fromEntries(
    (field.columns ?? []).map((column) => [column.id, storedCell(column, row.cells[column.id])]),
  );
}

export function TableStep({
  session,
  field,
  step,
  steps,
  onSession,
  onWarnings,
  onTyped,
  pending,
}: Props) {
  const part =
    session.role === undefined ? undefined : currentPart(session.questionnaire, session.role);
  const answered = part?.data[field.id];
  const [rows, setRows] = useState<Row[]>(() => rowsOf(field, answered));
  // The rows the step began with, or those taken over since while it stays open („Als Link speichern“):
  // every change sets a new list.
  const [untouched, setUntouched] = useState(rows);
  const [error, setError] = useState<
    { rowId?: string; column?: string; text: string } | undefined
  >();
  // The pressed "entfernen" goes with its row, "Weitere Zeile" with the last row the table takes;
  // without this the focus would fall to the page.
  const focusAfterChange = useRef<string | undefined>(undefined);
  useEffect(() => {
    const target = focusAfterChange.current;
    if (target === undefined) return;
    focusAfterChange.current = undefined;
    document.getElementById(target)?.focus();
  }, [rows]);
  // The button is below the last row: a refused cell is brought into sight and takes the focus. Its
  // name and message stand at its top, because its options may be higher than a phone's screen
  // (audit 2026-12-25).
  useEffect(() => {
    if (error?.rowId === undefined || error.column === undefined) return;
    const id = `field-${field.id}-${error.rowId}-${error.column}`;
    const cell = document.getElementById(`${id}-label`)?.parentElement;
    // Something else comes under the pointer of a double click.
    contentMoved();
    cell?.scrollIntoView({ block: 'start' });
    const input =
      document.getElementById(id) ??
      cell?.querySelector<HTMLElement>('input, button:not([tabindex="-1"])');
    input?.focus({ preventScroll: true });
  }, [error, field.id]);
  const page = field.pages?.find((candidate) => candidate.id === step.page);
  const columns = pageColumns(field, step.page);
  const label = field.rowLabel ?? 'Zeile';
  const context = { definition: session.form.definition, data: part?.data ?? {} };
  // One list per source, not per cell: a crafted answer has any number of lines (audit 2026-12-25).
  const offered = new Map<string, ReturnType<typeof suggestionOptions>>();
  for (const column of columns) {
    const source = column.suggestionsFrom;
    if (source !== undefined && !offered.has(source)) {
      offered.set(source, suggestionOptions(column, context));
    }
  }
  // Only the first page can be left without rows; a skipped question may stay without an answer.
  const mustAnswer = !page && step.required && step.state !== 'deferred';

  const raw = () =>
    rows.map((row) => ({
      [ROW_ID_KEY]: row.rowId,
      ...Object.fromEntries(
        (field.columns ?? []).map((column) => {
          const cell = row.cells[column.id];
          return [
            column.id,
            typeof cell === 'string' && cell.trim() === '' ? null : (cell ?? null),
          ];
        }),
      ),
    }));

  const update = (index: number, column: string, cell: unknown) => {
    setRows(
      rows.map((row, i) =>
        i === index ? { ...row, cells: { ...row.cells, [column]: cell } } : row,
      ),
    );
    setError(undefined);
  };

  /**
   * The rows checked and answered; undefined when refused (the table shows where). "Weiter" also
   * wants every required cell of this page, and an answer where the table must have one: rows left
   * entirely empty are none. A link that leaves keeps a half-filled row for the summary.
   */
  const commitRows = (requireCells = true): Session | undefined => {
    const check = normalizeRows(field, raw());
    if (!check.ok) {
      const rowId = check.row === undefined ? undefined : rows[check.row]?.rowId;
      setError({
        ...(rowId === undefined ? {} : { rowId }),
        ...(check.column === undefined ? {} : { column: check.column }),
        text: issueMessage(
          check.issue,
          check.column === undefined
            ? field
            : field.columns?.find((candidate) => candidate.id === check.column),
        ),
      });
      return undefined;
    }
    // Only the cells this page asks for must be filled here.
    const asked = new Set(columns.map((column) => column.id));
    const emptyRow = mustAnswer && check.value === null ? rows[0] : undefined;
    const checkedRows = emptyRow ? [{ [ROW_ID_KEY]: emptyRow.rowId }] : check.value;
    const firstGap = requireCells
      ? missingCells(field, checkedRows).find((gap) => asked.has(gap.column))
      : undefined;
    if (firstGap) {
      setError({
        rowId: firstGap.rowId,
        column: firstGap.column,
        text: page ? 'Bitte ausfüllen.' : 'Bitte ausfüllen oder die Zeile entfernen.',
      });
      return undefined;
    }
    const result = answer(session, field.id, raw());
    if (!result.ok) {
      setError({ text: result.message });
      return undefined;
    }
    onWarnings(result.session, result.warnings);
    return result.session;
  };
  // The rows typed here, half-filled ones too; an untouched table stays as it is (cycle 8).
  const typedRows = () => {
    if (rows === untouched) return session;
    const committed = commitRows(false);
    if (committed) setUntouched(rows);
    return committed;
  };
  usePendingCommit(pending, typedRows);
  useTyped(onTyped, rows !== untouched);
  const leave = (move: (s: Session) => Session) => {
    const committed = commitRows();
    if (committed) onSession(move(committed));
  };
  const next = () => leave(nextStep);
  const back = () => {
    const committed = typedRows();
    if (committed) onSession(previousStep(committed));
  };
  const choice = nextChoice(session, steps);

  const naming = titleColumns(field);
  const titleOf = (row: Row) => rowName(naming, storedCells(field, row));

  const first = steps[0]?.key === session.stepKey;
  const headingId = `field-${field.id}-${step.page ?? 'main'}-label`;
  return (
    <Card>
      <div className="question">
        <h2 id={headingId} tabIndex={-1}>
          {page ? page.question : (field.question ?? field.label)}
          {step.required ? '' : <span className="muted"> (freiwillig)</span>}
        </h2>
        <PassedOver session={session} step={step} />
        {page
          ? page.help !== undefined && <p className="help">{page.help}</p>
          : field.help !== undefined && <p className="help">{field.help}</p>}
        {!page && <Explainer path={field.explainer} />}
        {rows.length === 0 && <p className="muted">Noch keine Einträge.</p>}
        {rows.map((row, index) => {
          const stored = storedCells(field, row);
          const title = titleOf(row);
          return (
            <fieldset
              key={row.rowId}
              id={`field-${field.id}-${row.rowId}-row`}
              className="table-row"
              tabIndex={-1}
            >
              <legend>
                {label} {index + 1}
                {title === '' ? '' : `: ${title}`}
              </legend>
              {columns
                .filter((column) => columnShown(column, stored))
                .map((column) => {
                  const id = `field-${field.id}-${row.rowId}-${column.id}`;
                  const cell = row.cells[column.id];
                  if (column.carryFrom !== undefined) {
                    return (
                      <p key={column.id} className="table-cell muted">
                        {column.label}: {displayValue(column, stored[column.id] ?? null)}
                      </p>
                    );
                  }
                  return (
                    <div key={column.id} className="table-cell">
                      <span id={`${id}-label`} className="cell-label">
                        {column.question ?? column.label}
                        {column.required ? '' : ' (freiwillig)'}
                      </span>
                      {column.help !== undefined && <span className="help">{column.help}</span>}
                      {error?.rowId === row.rowId && error.column === column.id && (
                        <p className="field-error" role="alert" id={`${id}-error`}>
                          {error.text}
                        </p>
                      )}
                      <FieldInput
                        field={column}
                        id={id}
                        value={cell as FieldValue}
                        text={typeof cell === 'string' ? cell : ''}
                        onText={(text) => update(index, column.id, text)}
                        onChoose={(value) => {
                          // The message above goes and the options move up: a double click would
                          // choose the next one too.
                          if (error !== undefined) contentMoved();
                          update(index, column.id, value);
                        }}
                        onSubmit={next}
                        context={context}
                        offered={offered.get(column.suggestionsFrom ?? '') ?? []}
                        selectOnArrow
                        {...(error?.rowId === row.rowId && error.column === column.id
                          ? { errorId: `${id}-error` }
                          : {})}
                      />
                    </div>
                  );
                })}
              {!page && (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    const remaining = rows.filter((_, i) => i !== index);
                    const neighbour = rowAfterRemoval(
                      remaining.map((candidate) => candidate.rowId),
                      index,
                    );
                    focusAfterChange.current =
                      neighbour === undefined ? headingId : `field-${field.id}-${neighbour}-row`;
                    // The next row moves up under the pointer.
                    contentMoved();
                    setRows(remaining);
                    setError(undefined);
                  }}
                >
                  {label} {index + 1} entfernen
                </button>
              )}
            </fieldset>
          );
        })}
        {!page && canAddRow(field, rows.length) && (
          <button
            type="button"
            onClick={() => {
              const rowId = nextRowId(rows);
              if (!canAddRow(field, rows.length + 1)) {
                focusAfterChange.current = `field-${field.id}-${rowId}-row`;
              }
              // The new row comes where the button was.
              contentMoved();
              setRows([...rows, { rowId, cells: {} }]);
            }}
          >
            {rows.length === 0
              ? `${label} hinzufügen`
              : `Weitere Zeile: ${label} ${rows.length + 1}`}
          </button>
        )}
        {!page && !canAddRow(field, rows.length) && (
          <p className="muted">Mehr als {maxRowsOf(field)} Zeilen sind hier nicht möglich.</p>
        )}
        {error && error.column === undefined && (
          <p className="field-error" role="alert">
            {error.text}
          </p>
        )}
      </div>
      <div className="nav">
        <button type="button" className="back" disabled={first} onClick={back}>
          Zurück
        </button>
        {!page && rows.length === 0 && step.state !== 'deferred' && (
          <button
            type="button"
            onClick={() => {
              const result = deferEmptied(session, field.id);
              if (!result.ok) return setError({ text: result.message });
              // As in a question: only deleted rows end the message of an earlier answer.
              if (answered !== undefined && answered !== null) {
                onWarnings(result.session, result.warnings);
              }
              onSession(nextStep(result.session));
            }}
          >
            Vorerst überspringen
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={mustAnswer && rows.length === 0}
          onClick={next}
        >
          {choice.backToSummary ? 'Zurück zur Zusammenfassung' : 'Weiter'}
        </button>
        {choice.skip && (
          <button
            type="button"
            disabled={mustAnswer && rows.length === 0}
            onClick={() => leave(skipToMissing)}
          >
            {choice.skip.kind === 'summary'
              ? 'Zur Zusammenfassung'
              : 'Zur nächsten fehlenden Angabe'}
          </button>
        )}
      </div>
    </Card>
  );
}
