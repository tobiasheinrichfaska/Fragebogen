// The wage types (Lohnarten) of a payroll table: number and name of each, a further one, one less. In
// the monthly report and on the Stammdaten-Link page, where the Kanzlei gives them per client (Tobias
// 2026-12-26).
import { useEffect, useRef, useState } from 'react';
import { PAYROLL_KIND_LABELS, PAYROLL_KINDS, type PayrollKind } from '../logic/payrollTable';
import { addColumn, canRemoveColumn, draftCells, type DraftColumn } from '../logic/payrollDraft';
import { MAX_PAYROLL_COLUMNS } from '../logic/payrollTable';
import { PAYROLL_KEYS } from '../logic/payrollInput';
import { contentMoved } from './strayClicks';

interface Props {
  /** Begins the ids of the inputs. */
  id: string;
  columns: readonly DraftColumn[];
  onChange: (columns: DraftColumn[]) => void;
  /** Takes the column out, with everything typed in it; asks before that where something is. */
  onRemove: (column: DraftColumn) => boolean;
  error?: { at: string; text: string } | undefined;
}

export function PayrollColumns({ id, columns, onChange, onRemove, error }: Props) {
  const [kind, setKind] = useState<PayrollKind | ''>('');
  // A new column takes the focus to be named; the button of a removed one goes with it.
  const focusAfterChange = useRef<string | undefined>(undefined);
  useEffect(() => {
    const target = focusAfterChange.current;
    if (target === undefined) return;
    focusAfterChange.current = undefined;
    document.getElementById(target)?.focus();
  }, [columns]);
  const boxOf = (key: string) => `${id}-${key}`;
  const change = (column: DraftColumn, part: 'number' | 'label', text: string) =>
    onChange(columns.map((other) => (other.id === column.id ? { ...other, [part]: text } : other)));
  // The two of absence come with the hours and once only.
  const offered = PAYROLL_KINDS.filter(
    (candidate) =>
      (candidate !== 'urlaubslohn' && candidate !== 'krankheitslohn') ||
      !columns.some((column) => column.kind === candidate),
  );
  const full = columns.length >= MAX_PAYROLL_COLUMNS;
  const nameOf = (column: DraftColumn, i: number) =>
    column.label.trim() === '' ? `Lohnart ${i + 1}` : column.label.trim();
  return (
    <div className="payroll-columns">
      {columns.length > 0 && (
        <ul>
          {columns.map((column, i) => {
            const keys = {
              number: PAYROLL_KEYS.column(column.id, 'number'),
              label: PAYROLL_KEYS.column(column.id, 'label'),
            };
            const refused = error?.at === keys.number || error?.at === keys.label;
            const input = (part: 'number' | 'label', name: string) => (
              <label className={`payroll-column-${part}`}>
                <span>{name}</span>
                <input
                  id={boxOf(keys[part])}
                  type="text"
                  value={column[part]}
                  autoComplete="off"
                  {...(part === 'number' ? { inputMode: 'numeric' as const } : {})}
                  {...(error?.at === keys[part]
                    ? { 'aria-invalid': true, 'aria-describedby': `${id}-column-error` }
                    : {})}
                  onChange={(event) => change(column, part, event.target.value)}
                />
              </label>
            );
            return (
              <li key={column.id}>
                {refused && (
                  <p className="field-error" role="alert" id={`${id}-column-error`}>
                    {error?.text}
                  </p>
                )}
                {input('number', 'Nummer')}
                {input('label', 'Bezeichnung')}
                <span className="muted payroll-column-kind">
                  {PAYROLL_KIND_LABELS[column.kind]}
                </span>
                {canRemoveColumn(columns, column) && (
                  <button
                    type="button"
                    className="link"
                    aria-label={`${nameOf(column, i)} entfernen`}
                    onClick={() => {
                      const next = columns[i + 1] ?? columns[i - 1];
                      if (!onRemove(column)) return;
                      contentMoved();
                      focusAfterChange.current = next
                        ? boxOf(PAYROLL_KEYS.column(next.id, 'label'))
                        : `${id}-new-kind`;
                    }}
                  >
                    entfernen
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {full ? (
        <p className="muted">Mehr als {MAX_PAYROLL_COLUMNS} Lohnarten sind hier nicht möglich.</p>
      ) : (
        <div className="payroll-new-column">
          <label htmlFor={`${id}-new-kind`}>Weitere Lohnart hinzufügen</label>
          <select
            id={`${id}-new-kind`}
            value={kind}
            onChange={(event) => setKind(event.target.value as PayrollKind | '')}
          >
            <option value="">Bitte wählen, was darin steht …</option>
            {offered.map((candidate) => (
              <option key={candidate} value={candidate}>
                {PAYROLL_KIND_LABELS[candidate]}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={kind === ''}
            onClick={() => {
              if (kind === '') return;
              const added = addColumn(columns, kind);
              contentMoved();
              focusAfterChange.current = boxOf(PAYROLL_KEYS.column(added.id, 'label'));
              setKind('');
              onChange(added.columns);
            }}
          >
            Hinzufügen
          </button>
        </div>
      )}
      {columns.length > 0 && (
        <p className="muted">
          Die Tabelle hat damit diese Spalten:{' '}
          {draftCells(columns)
            .map(({ name }) => name)
            .join('; ')
            .replace(/\.?$/, '.')}
        </p>
      )}
    </div>
  );
}
