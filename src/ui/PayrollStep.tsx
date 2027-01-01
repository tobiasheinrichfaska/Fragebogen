// Interview step for the payroll table of the monthly report (Tobias 2026-12-26): one row per person,
// one column per wage type, typed like in a spreadsheet — Tab goes right, Enter and the arrows go down
// and up. On a phone the same table shows a card per person. Hours, holidays and sickness may come from
// the person's calendar: then the cell shows its sum and is changed there. "Weiter" checks everything
// and points at the box that is wrong.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { InterviewStep } from '../logic/interview';
import { issueMessage } from '../logic/issues';
import type { FieldDefinition } from '../logic/model';
import { canAddRow, maxRowsOf, missingCells, normalizePayrollTable } from '../logic/normalize';
import {
  addRow,
  cellWay,
  changeRow,
  columnInUse,
  holdsLastMonth,
  draftCells,
  draftOf,
  hasPeople,
  hasTypedValue,
  lateValuesOnly,
  linkedText,
  monthTitle,
  rawOf,
  readable,
  removeColumn,
  removeRow,
  typedChange,
  usualRateOf,
  type DraftRow,
  type PayrollDraft,
  type TapChoice,
} from '../logic/payrollDraft';
import { isCompared } from '../logic/payrollGrid';
import { PAYROLL_KEYS } from '../logic/payrollInput';
import { payrollMonth } from '../logic/payrollHints';
import { personName, readPayroll, staysInCells, supplementOf } from '../logic/payrollTable';
import { currentPart } from '../logic/questionnaire';
import {
  answer,
  defer,
  deferEmptied,
  nextChoice,
  nextStep,
  previousStep,
  skipToMissing,
  type Session,
} from '../logic/session';
import { Card, Explainer } from './common';
import { rowAfterRemoval } from './fieldKinds';
import { PayrollCalendar } from './PayrollCalendar';
import { PayrollColumns } from './PayrollColumns';
import { usePendingCommit, useTyped, type PendingRef } from './pendingCommit';
import { contentMoved } from './strayClicks';

interface Props {
  session: Session;
  field: FieldDefinition;
  step: Extract<InterviewStep, { kind: 'question' }>;
  /** The interview's steps, computed once per render of the screen (stepsFor). */
  steps: readonly InterviewStep[];
  onSession: (session: Session) => void;
  /** The warnings of an answer taken over (none: a message of an earlier answer goes). */
  onWarnings: (session: Session, warnings: readonly string[]) => void;
  /** Whether something was changed here and not taken over yet. */
  onTyped: (typed: boolean) => void;
  pending?: PendingRef;
}

const ID = 'payroll';
const boxId = (key: string) => `${ID}-${key}`;

export function PayrollStep({
  session,
  field,
  step,
  steps,
  onSession,
  onWarnings,
  onTyped,
  pending,
}: Props) {
  const data =
    (session.role === undefined
      ? undefined
      : currentPart(session.questionnaire, session.role)?.data) ?? {};
  const [draft, setDraft] = useState<PayrollDraft>(() => {
    const own = readPayroll(data[field.id]);
    return draftOf(
      field.supplements === undefined
        ? own
        : supplementOf(readPayroll(data[field.supplements]), own),
    );
  });
  // What the step began with, or what was taken over since while it stays open („Als Link speichern“):
  // every change makes a new draft.
  const [untouched, setUntouched] = useState(draft);
  // Of the late values the rows behind the stored ones are proposals of the report.
  const [proposed] = useState(() => draft.rows.slice(readPayroll(data[field.id]).rows.length));
  const [error, setError] = useState<{ at?: string; text: string } | undefined>();
  const [calendarOf, setCalendarOf] = useState<string | undefined>();
  // What a tap on a day enters at first: that of the column the calendar was opened from, else one after the other.
  const [firstTap, setFirstTap] = useState<TapChoice>('reihum');
  const [columnsOpen, setColumnsOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const focusAfterChange = useRef<string | undefined>(undefined);
  const month = payrollMonth(field, (id) => data[id]);
  const { columns, rows } = draft;
  // The people of last month's report stay compared, even when all of them were removed again.
  const [compared] = useState(() => isCompared(rows));
  const heads = useMemo(() => draftCells(columns), [columns]);

  // The pressed button went with its row or its page.
  useEffect(() => {
    const target = focusAfterChange.current;
    if (target === undefined) return;
    focusAfterChange.current = undefined;
    const element = document.getElementById(boxId(target));
    if (element) element.focus();
    else {
      const heading = card.current?.closest('.card')?.querySelector('h2');
      // A calendar opened from a row further down begins at its heading: whose it is, and how.
      if (target === 'kalender') heading?.scrollIntoView({ block: 'start' });
      heading?.focus({ preventScroll: true });
    }
  }, [draft, calendarOf]);
  // A refused box is brought into sight and takes the focus; its message stands in its cell.
  useEffect(() => {
    if (error === undefined) return;
    contentMoved();
    const box = error.at === undefined ? undefined : document.getElementById(boxId(error.at));
    box?.scrollIntoView({ block: 'center', inline: 'center' });
    box?.focus({ preventScroll: true });
  }, [error]);

  const change = (next: PayrollDraft) => {
    setDraft(next);
    setError(undefined);
  };
  const changePerson = (rowId: string, part: Partial<DraftRow>) =>
    change(changeRow(draft, rowId, (row) => ({ ...row, ...part })));

  const refuse = (text: string, at?: string) => {
    const [first = '', part] = at?.split('/') ?? [];
    setCalendarOf(part === 'tag' ? first : undefined);
    if (first === 'spalte') setColumnsOpen(true);
    setError({ text, ...(at === undefined ? {} : { at }) });
    return undefined;
  };

  const mustAnswer = step.required && step.state !== 'deferred';
  // Of the late values whoever stands there as proposed is left out: nobody has said anything yet.
  const kept = field.supplements === undefined ? draft : lateValuesOnly(draft, proposed);
  const nobody = !hasPeople(kept);

  /** The table checked and answered; undefined when refused (the table shows where). */
  const commit = (complete: boolean): Session | undefined => {
    const raw = rawOf(kept);
    const check = normalizePayrollTable(field, raw);
    if (!check.ok) return refuse(issueMessage(check.issue, check.bounds ?? field), check.at);
    if (complete && mustAnswer && nobody) {
      return refuse(
        field.supplements === undefined
          ? 'Bitte mindestens eine Person eintragen.'
          : 'Bitte mindestens einen Wert eintragen. Gibt es keine Nachträge, gehen Sie zurück und antworten Sie mit „Nein“.',
        rows[0] && PAYROLL_KEYS.person(rows[0].rowId, 'name'),
      );
    }
    const gap = complete ? missingCells(field, check.value)[0] : undefined;
    if (gap) {
      return refuse('Bitte den Namen eintragen.', PAYROLL_KEYS.person(gap.rowId, 'name'));
    }
    const result = answer(session, field.id, raw);
    if (!result.ok) return refuse(result.message);
    onWarnings(result.session, result.warnings);
    return result.session;
  };
  const typed = () => {
    if (draft === untouched) return session;
    const committed = commit(false);
    if (committed) setUntouched(draft);
    return committed;
  };
  usePendingCommit(pending, typed);
  useTyped(onTyped, draft !== untouched);
  const leave = (move: (s: Session) => Session) => {
    const committed = commit(true);
    if (committed) onSession(move(committed));
  };
  const back = () => {
    const committed = typed();
    if (committed) onSession(previousStep(committed));
  };
  const skip = () => {
    // The wage types stay, e.g. those of the link: only people are still to come.
    const current = typed();
    if (!current) return;
    const deferred = defer(current, field.id);
    const result = deferred.ok ? deferred : deferEmptied(current, field.id);
    if (!result.ok) return refuse(result.message);
    onSession(nextStep(result.session));
  };
  const choice = nextChoice(session, steps);

  const person = calendarOf === undefined ? -1 : rows.findIndex((r) => r.rowId === calendarOf);
  const shown = rows[person];
  if (shown && month !== undefined) {
    return (
      <Card>
        <div ref={card} />
        <PayrollCalendar
          key={shown.rowId}
          id={ID}
          columns={columns}
          row={shown}
          index={person}
          month={month}
          firstTap={firstTap}
          error={error?.at === undefined ? undefined : { at: error.at, text: error.text }}
          onChange={(row) => change(changeRow(draft, shown.rowId, () => row))}
          onRefuse={refuse}
          onDone={() => {
            contentMoved();
            focusAfterChange.current = `${shown.rowId}/kalender`;
            setCalendarOf(undefined);
          }}
        />
      </Card>
    );
  }

  const openCalendar = (rowId: string, from?: string) => {
    setFirstTap(from === 'krank' || from === 'urlaub' ? from : 'reihum');
    contentMoved();
    focusAfterChange.current = 'kalender';
    setError(undefined);
    setCalendarOf(rowId);
  };
  const first = steps[0]?.key === session.stepKey;
  const refusedColumn = error?.at?.startsWith('spalte/') === true;
  const typedByHand = (way: ReturnType<typeof cellWay>) =>
    way !== 'none' && (way !== 'calendar' || month === undefined);
  /** The cells of a row that are boxes to type in, not a sum of the calendar or left empty. */
  const boxesOf = (row: DraftRow) => {
    // Read once per row: a full calendar takes its time.
    const read = readable(row);
    return heads.filter(
      (head) =>
        !(head.kind === 'amount' && linkedText(read, head.target) !== undefined) &&
        typedByHand(cellWay(columns, row, head)),
    );
  };
  const keyOf = (row: DraftRow, head: (typeof heads)[number]) =>
    PAYROLL_KEYS[head.kind === 'rate' ? 'rate' : 'cell'](row.rowId, head.id);
  // The message stands at its box; what belongs to none stands above the table.
  const inTable =
    error?.at !== undefined &&
    rows.some((row) =>
      [
        PAYROLL_KEYS.person(row.rowId, 'number'),
        PAYROLL_KEYS.person(row.rowId, 'name'),
        ...boxesOf(row).map((head) => keyOf(row, head)),
      ].includes(error.at ?? ''),
    );
  const message = (key?: string) =>
    error !== undefined &&
    error.at === (key ?? error.at) && (
      <p className="field-error" role="alert" id={`${ID}-error`}>
        {error.text}
      </p>
    );
  return (
    <Card>
      <div className="question payroll" ref={card}>
        <h2 tabIndex={-1}>
          {field.question ?? field.label}
          {step.required ? '' : <span className="muted"> (freiwillig)</span>}
        </h2>
        {month !== undefined && <p className="payroll-month">{monthTitle(month)}</p>}
        {field.help !== undefined && <p className="help">{field.help}</p>}
        <Explainer path={field.explainer} />
        <details
          className="payroll-details"
          open={columnsOpen}
          onToggle={(event) => setColumnsOpen(event.currentTarget.open)}
        >
          <summary>Lohnarten (Spalten) ändern oder ergänzen</summary>
          <PayrollColumns
            id={ID}
            columns={columns}
            error={
              refusedColumn && error.at !== undefined
                ? { at: error.at, text: error.text }
                : undefined
            }
            onChange={(next) => change({ ...draft, columns: next })}
            onRemove={(column) => {
              if (field.supplements === undefined && holdsLastMonth(draft, column.id)) {
                refuse(
                  `In der Spalte „${column.label}“ stand im Vormonat etwas. Bitte lassen Sie sie stehen und die Felder leer: Dann erfährt die lohnabrechnende Stelle, dass es entfällt. Im nächsten Monat lässt sie sich entfernen.`,
                  PAYROLL_KEYS.column(column.id, 'label'),
                );
                return false;
              }
              if (
                columnInUse(draft, column.id) &&
                !confirm(
                  `In der Spalte „${column.label}“ stehen Werte. Sie gehen mit der Spalte verloren. Spalte entfernen?`,
                )
              ) {
                return false;
              }
              change(removeColumn(draft, column.id));
              return true;
            }}
          />
        </details>
        {!refusedColumn && !inTable && message()}
        {rows.length === 0 && <p className="muted">Noch niemand eingetragen.</p>}
        {rows.length > 0 && (
          <div className="payroll-scroll">
            <table className="payroll-table" onKeyDown={moveInTable}>
              <thead>
                <tr>
                  <th scope="col">Nr.</th>
                  <th scope="col">Name</th>
                  {heads.map((head) => (
                    <th key={`${head.kind}-${head.id}`} scope="col">
                      {head.label === '' ? 'Neue Lohnart' : head.label}
                      {head.number !== null && <span>{head.number}</span>}
                      <span>{head.unit}</span>
                    </th>
                  ))}
                  <th scope="col">
                    <span className="visually-hidden">Weiteres</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const read = readable(row);
                  const name = personName(read, index);
                  const refused = (key: string) =>
                    error?.at === key
                      ? { 'aria-invalid': true, 'aria-describedby': `${ID}-error` }
                      : {};
                  const box = (part: 'number' | 'name', label: string) => {
                    const key = PAYROLL_KEYS.person(row.rowId, part);
                    return (
                      <>
                        <span className="payroll-label" aria-hidden="true">
                          {label}
                        </span>
                        {message(key)}
                        <input
                          id={boxId(key)}
                          data-column={part}
                          type="text"
                          autoComplete="off"
                          aria-label={`${label}, Zeile ${index + 1}`}
                          value={row[part]}
                          onChange={(event) =>
                            changePerson(row.rowId, { [part]: event.target.value })
                          }
                          {...refused(key)}
                        />
                      </>
                    );
                  };
                  return (
                    <tr key={row.rowId}>
                      <td className="payroll-number">{box('number', 'Nr.')}</td>
                      <td className="payroll-name">{box('name', 'Name')}</td>
                      {heads.map((head) => {
                        const linked =
                          head.kind === 'amount' ? linkedText(read, head.target) : undefined;
                        const label = (
                          <span className="payroll-label" aria-hidden="true">
                            {head.name}
                          </span>
                        );
                        const column = `${head.kind}-${head.id}`;
                        if (linked !== undefined) {
                          return (
                            <td key={column}>
                              {label}
                              <button
                                type="button"
                                className="payroll-linked"
                                data-column={column}
                                aria-label={`${head.name}, ${name}: ${linked} bearbeiten, aus dem Kalender`}
                                onClick={() => openCalendar(row.rowId, head.id)}
                              >
                                {linked} <span>bearbeiten</span>
                              </button>
                            </td>
                          );
                        }
                        const way = cellWay(columns, row, head);
                        if (way === 'none') {
                          return <td key={column} className="payroll-none" />;
                        }
                        if (!typedByHand(way)) {
                          return (
                            <td key={column}>
                              {label}
                              <button
                                type="button"
                                className="payroll-linked"
                                data-column={column}
                                aria-label={`${head.name}, ${name}: im Kalender eintragen`}
                                onClick={() => openCalendar(row.rowId, head.id)}
                              >
                                <span>Kalender</span>
                              </button>
                            </td>
                          );
                        }
                        const usual = usualRateOf(columns, row, head);
                        const texts = head.kind === 'rate' ? row.rates : row.cells;
                        const key = keyOf(row, head);
                        const text = texts[head.id] ?? '';
                        const stays =
                          head.kind === 'rate' ||
                          (typeof head.target !== 'string' && staysInCells(head.target));
                        const change = stays
                          ? typedChange(row, head.id, text, {
                              compared,
                              late: field.supplements !== undefined,
                            })
                          : undefined;
                        return (
                          <td key={column}>
                            {label}
                            {message(key)}
                            <input
                              id={boxId(key)}
                              data-column={column}
                              type="text"
                              inputMode="decimal"
                              autoComplete="off"
                              aria-label={`${head.name}, ${name}${change ? `, ${change.text}` : ''}${usual ? `, leer wie ${usual.label}` : ''}`}
                              placeholder={usual?.rate}
                              value={text}
                              onChange={(event) =>
                                changePerson(row.rowId, {
                                  [head.kind === 'rate' ? 'rates' : 'cells']: {
                                    ...texts,
                                    [head.id]: event.target.value,
                                  },
                                })
                              }
                              {...refused(key)}
                            />
                            {change && (
                              <span
                                className={change.changed ? 'payroll-change' : 'payroll-same'}
                                aria-hidden="true"
                              >
                                {change.text}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="payroll-actions">
                        <button
                          type="button"
                          className="link"
                          id={boxId(`${row.rowId}/kalender`)}
                          disabled={month === undefined}
                          aria-label={`Kalender: ${name}`}
                          onClick={() => openCalendar(row.rowId)}
                        >
                          Kalender
                        </button>
                        {field.supplements === undefined && (
                          <label>
                            <input
                              type="checkbox"
                              checked={row.leaves}
                              aria-label={`scheidet aus: ${name}`}
                              onChange={(event) =>
                                changePerson(row.rowId, { leaves: event.target.checked })
                              }
                            />{' '}
                            scheidet aus
                          </label>
                        )}
                        <button
                          type="button"
                          className="link"
                          aria-label={`${name} entfernen`}
                          onClick={() => {
                            if (
                              hasTypedValue(row) &&
                              !confirm(`${name} mit allen Werten aus der Tabelle entfernen?`)
                            ) {
                              return;
                            }
                            const next = rowAfterRemoval(
                              rows.map(({ rowId }) => rowId).filter((id) => id !== row.rowId),
                              index,
                            );
                            contentMoved();
                            focusAfterChange.current =
                              next === undefined ? 'neu' : PAYROLL_KEYS.person(next, 'name');
                            change(removeRow(draft, row.rowId));
                          }}
                        >
                          entfernen
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {month === undefined && (
          <p className="muted">Den Kalender gibt es, sobald der Abrechnungsmonat angegeben ist.</p>
        )}
        {canAddRow(field, rows.length) ? (
          <button
            type="button"
            id={boxId('neu')}
            onClick={() => {
              const next = addRow(draft);
              contentMoved();
              focusAfterChange.current = PAYROLL_KEYS.person(
                next.rows.at(-1)?.rowId ?? '',
                'number',
              );
              change(next);
            }}
          >
            Person hinzufügen
          </button>
        ) : (
          <p className="muted">Mehr als {maxRowsOf(field)} Personen sind hier nicht möglich.</p>
        )}
      </div>
      <div className="nav">
        <button type="button" className="back" disabled={first} onClick={back}>
          Zurück
        </button>
        {nobody && step.state !== 'deferred' && (
          <button type="button" onClick={skip}>
            Vorerst überspringen
          </button>
        )}
        <button type="button" className="primary" onClick={() => leave(nextStep)}>
          {choice.backToSummary ? 'Zurück zur Zusammenfassung' : 'Weiter'}
        </button>
        {choice.skip && (
          <button type="button" onClick={() => leave(skipToMissing)}>
            {choice.skip.kind === 'summary'
              ? 'Zur Zusammenfassung'
              : 'Zur nächsten fehlenden Angabe'}
          </button>
        )}
      </div>
    </Card>
  );
}

/**
 * Enter and the arrows go down and up in the column, left and right once the cursor is at the end of
 * the text: like in a spreadsheet, and a text can still be corrected with them.
 */
function moveInTable(event: KeyboardEvent<HTMLTableElement>): void {
  const box = event.target as HTMLElement;
  const column = box.dataset.column;
  const row = box.closest('tr');
  if (column === undefined || !row || event.altKey || event.ctrlKey || event.metaKey) return;
  const go = (next: Element | null | undefined) => {
    if (!(next instanceof HTMLElement)) return;
    event.preventDefault();
    next.focus();
    if (next instanceof HTMLInputElement) next.select();
  };
  const input = box instanceof HTMLInputElement ? box : undefined;
  const down = event.key === 'ArrowDown' || (event.key === 'Enter' && input && !event.shiftKey);
  if (down || event.key === 'ArrowUp' || (event.key === 'Enter' && input)) {
    let next = down ? row.nextElementSibling : row.previousElementSibling;
    if (!next && event.key === 'Enter' && down) {
      return go(document.getElementById(boxId('neu')));
    }
    while (next && !next.querySelector(`[data-column="${column}"]`)) {
      next = down ? next.nextElementSibling : next.previousElementSibling;
    }
    return go(next?.querySelector(`[data-column="${column}"]`));
  }
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const right = event.key === 'ArrowRight';
  // Marked as a whole, as after a jump, the text has no cursor to move.
  const all = input && input.selectionStart === 0 && input.selectionEnd === input.value.length;
  const edge = right ? input?.value.length : 0;
  if (input && !all && (input.selectionStart !== edge || input.selectionEnd !== edge)) return;
  const boxes = [...row.querySelectorAll('[data-column]')];
  go(boxes[boxes.indexOf(box) + (right ? 1 : -1)]);
}
