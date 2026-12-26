// A payroll table to read: in the summary, for the Kanzlei and over the signature of another station.
// Only columns somebody has a value in; the sums and the calendars below.
import type { ReactNode } from 'react';
import { displayValue } from '../logic/display';
import type { FieldDefinition, FieldValue } from '../logic/model';
import { payrollGrid } from '../logic/payrollGrid';
import { payrollSums, sumNotes } from '../logic/payrollSums';
import { readPayroll } from '../logic/payrollTable';

/** An answer in a summary: a payroll table as a table, everything else as text. */
export function AnswerText({
  field,
  value,
  children,
}: {
  field: FieldDefinition;
  value: FieldValue | undefined;
  children?: ReactNode;
}) {
  if (field.type !== 'payrollTable') {
    return (
      <dd>
        {displayValue(field, value)}
        {children}
      </dd>
    );
  }
  return (
    <dd className="payroll-answer">
      <PayrollView value={value} label={field.label} late={field.supplements !== undefined} />
      {children}
    </dd>
  );
}

function PayrollView({
  value,
  label,
  late,
}: {
  value: FieldValue | undefined;
  label: string;
  late: boolean;
}) {
  const table = readPayroll(value);
  const { columns, rows } = payrollGrid(table, late);
  const sums = payrollSums(table);
  if (rows.length === 0) return <>–</>;
  const calendars = rows.filter(({ days }) => days !== '');
  const person = ({ number, name }: { number: string; name: string }) =>
    [number, name].filter((part) => part !== '').join(' ');
  return (
    <div className="payroll-view">
      {/* Scrolled sideways with the keyboard, too. */}
      <div className="payroll-scroll" tabIndex={0} role="region" aria-label={label}>
        <table>
          <thead>
            <tr>
              <th scope="col">Nr.</th>
              <th scope="col">Name</th>
              {columns.map((column) => (
                <th key={column.key} scope="col">
                  {column.label}
                  {column.number !== null && <span>{column.number}</span>}
                  {column.unit !== '' && <span>{column.unit}</span>}
                </th>
              ))}
              {sums.gross !== '' && <th scope="col">Brutto</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.rowId}>
                <td>{row.number}</td>
                <th scope="row">
                  {row.name}
                  {row.leaves && <span>scheidet aus</span>}
                </th>
                {row.cells.map(({ text, change }, i) => (
                  <td key={columns[i]?.key} className="amount">
                    {text}
                    {change && (
                      <span className={change.changed ? 'payroll-change' : 'payroll-same'}>
                        {change.text}
                      </span>
                    )}
                  </td>
                ))}
                {sums.gross !== '' && <td className="amount">{sums.grossOf.get(row.rowId)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sums.lines.length > 0 && (
        <table className="payroll-sums">
          <caption>Summen zum Abgleich</caption>
          <tbody>
            {sums.lines.map(({ key, title, quantity, amount }) => (
              <tr key={key}>
                <th scope="row">{title}</th>
                <td className="amount">{quantity}</td>
                <td className="amount">{amount}</td>
              </tr>
            ))}
          </tbody>
          {sums.gross !== '' && (
            <tfoot>
              <tr>
                <th scope="row">Gesamtbrutto</th>
                <td />
                <td className="amount">{sums.gross}</td>
              </tr>
            </tfoot>
          )}
        </table>
      )}
      {sumNotes(sums).map((note) => (
        <p key={note} className="muted payroll-view-days">
          {note}
        </p>
      ))}
      {calendars.map((row) => (
        <p key={row.rowId} className="payroll-view-days">
          Kalender {person(row)}: {row.days}
        </p>
      ))}
    </div>
  );
}
