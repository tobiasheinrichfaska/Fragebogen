// The calendar of one person in the monthly report (Tobias 2026-12-26): hours per day, several entries
// a day, Enter goes on to the next one; with a salary a tap on the day is enough: it enters what is
// chosen above the month, holidays, half a day of them or sickness (Tobias 2026-12-27). What it holds are the
// sums of the table, computed by the logic layer.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { monthWeeks } from '../logic/calendar';
import { formatGermanDate } from '../logic/dates';
import { issueMessage } from '../logic/issues';
import type { IsoDate } from '../logic/model';
import {
  calendarToTable,
  calendarTotals,
  columnOf,
  dayName,
  draftCells,
  entriesOf,
  entriesOutsideMonth,
  entryKeys,
  entryKinds,
  firstHours,
  monthTitle,
  readable,
  TAP_CHOICES,
  tapDay,
  tapsOnly,
  typedBesideCalendar,
  unreadableEntry,
  usualRateOf,
  withDay,
  type DraftColumn,
  type DraftEntry,
  type DraftRow,
  type TapChoice,
} from '../logic/payrollDraft';
import { absenceWithoutHours } from '../logic/payrollHints';
import {
  DAY_MARK_LABELS,
  DAY_MARKS,
  isDayMark,
  isLostKind,
  personName,
} from '../logic/payrollTable';
import { RadioButtons } from './RadioButtons';
import { contentMoved } from './strayClicks';

interface Props {
  id: string;
  columns: readonly DraftColumn[];
  row: DraftRow;
  index: number;
  month: string;
  /** What a tap on a day enters at first. */
  firstTap: TapChoice;
  onChange: (row: DraftRow) => void;
  onDone: () => void;
  /** Shows a refusal at the box of an entry. */
  onRefuse: (text: string, at: string) => void;
  error?: { at: string; text: string } | undefined;
}

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const LETTERS = { urlaub: 'U', halberUrlaub: 'H', krank: 'K' } as const;

export function PayrollCalendar(props: Props) {
  const { columns, row, index, month, onChange, onDone, onRefuse, error } = props;
  // With a salary only the days count.
  const taps = tapsOnly(columns, row);
  const heading = useRef<HTMLHeadingElement>(null);
  const outside = entriesOutsideMonth(row, month);
  const beside = typedBesideCalendar(columns, row);
  const totals = calendarTotals(columns, row);
  const name = personName(readable(row), index);
  return (
    <>
      <div className="question payroll-calendar">
        <h2 ref={heading} tabIndex={-1}>
          {`Kalender: ${name}, ${monthTitle(month)}`}
        </h2>
        <p className="help">
          {!taps
            ? 'Tragen Sie je Tag die Stunden ein; die Eingabetaste springt zum nächsten Tag. „Weiterer Eintrag“ trennt zum Beispiel halb gearbeitet und halb krank. Für einen halben Tag Urlaub wählen Sie „halber Urlaubstag“. Bei Urlaub und Krankheit gehören die ausgefallenen Stunden dazu, wenn nach Stunden bezahlt wird.'
            : 'Wählen Sie, was ein Tipp auf einen Tag einträgt; ein zweiter Tipp leert den Tag wieder. „Der Reihe nach“ wechselt mit jedem Tipp: Urlaub, halber Urlaubstag, krank, leer.'}
        </p>
        {beside.length > 0 && (
          <p className="link-note">
            In der Tabelle von Hand eingetragen: {beside.join(', ')}. Sobald der Kalender dazu einen
            Eintrag hat, gilt seine Summe.
          </p>
        )}
        {outside.length > 0 && (
          <div className="banner banner-warning" role="alert">
            <div>
              <p>
                Einträge außerhalb dieses Monats:{' '}
                {[...new Set(outside.map(({ date }) => formatGermanDate(date)))].join(', ')}.
              </p>
              <button
                type="button"
                onClick={() => {
                  heading.current?.focus({ preventScroll: true });
                  contentMoved();
                  onChange({ ...row, days: row.days.filter((entry) => !outside.includes(entry)) });
                }}
              >
                Diese Einträge entfernen
              </button>
            </div>
          </div>
        )}
        {!taps && <LostRates {...props} />}
        {taps ? <TapGrid {...props} /> : <DayList {...props} error={error} />}
        <p className="calendar-summary" aria-live="polite">
          {totals.length === 0 ? 'Noch keine Einträge.' : `Summe: ${totals.join(', ')}`}
        </p>
      </div>
      <div className="nav">
        {row.days.length > 0 && !taps && (
          <button
            type="button"
            className="back"
            onClick={() => {
              const unread = unreadableEntry(columns, row);
              if (unread) return onRefuse(issueMessage(unread.issue, unread.bounds), unread.at);
              const kept = totals.join(', ');
              const open = absenceWithoutHours(
                { columns: columns.map(columnOf), rows: [] },
                readable(row),
              );
              const lost =
                open.length === 0
                  ? ''
                  : ` Ohne Stunden stehen noch: ${open.join(', ')}. Tragen Sie sie besser vorher ein, sonst fehlt dafür der Lohn.`;
              if (
                !confirm(
                  `Die Tage gehen verloren, die Summen bleiben und lassen sich dann in der Tabelle ändern${kept === '' ? '' : ` (${kept})`}.${lost} Kalender leeren?`,
                )
              ) {
                return;
              }
              onChange(calendarToTable(columns, row));
              onDone();
            }}
          >
            Kalender leeren, Summen behalten
          </button>
        )}
        <button type="button" className="primary" onClick={onDone}>
          Fertig – zur Tabelle
        </button>
      </div>
    </>
  );
}

/** The rate of the hours lost, the same box as in the table: empty, the usual wage holds. */
function LostRates({ id, columns, row, onChange }: Props) {
  const rates = draftCells(columns).filter(
    ({ kind, target }) => kind === 'rate' && isLostKind(target.kind),
  );
  if (rates.length === 0) return null;
  return (
    <div className="payroll-rates">
      {rates.map((cell) => {
        const usual = usualRateOf(columns, row, cell);
        return (
          <label key={cell.id}>
            <span>{cell.name}</span>
            <input
              id={`${id}-${cell.id}-satz`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={row.rates[cell.id] ?? ''}
              placeholder={usual?.rate}
              onChange={(event) =>
                onChange({ ...row, rates: { ...row.rates, [cell.id]: event.target.value } })
              }
            />
            {usual && <span className="payroll-same">leer: wie {usual.label}</span>}
          </label>
        );
      })}
    </div>
  );
}

function TapGrid({ row, month, firstTap, onChange }: Props) {
  const [chosen, setChosen] = useState<TapChoice>(firstTap);
  const marks = new Map(row.days.map(({ date, what }) => [date, what]));
  return (
    <div className="calendar">
      <RadioButtons
        className="choices payroll-marks"
        aria-label="Was tragen Sie ein?"
        options={TAP_CHOICES.map((choice, i) => ({
          key: choice,
          label:
            choice === 'reihum' ? (
              'der Reihe nach'
            ) : (
              <>
                <span className={`day-mark mark-${i}`}>{LETTERS[choice]}</span>{' '}
                {DAY_MARK_LABELS[choice]}
              </>
            ),
        }))}
        chosen={chosen}
        onChoose={(key) => setChosen(TAP_CHOICES.find((choice) => choice === key) ?? chosen)}
        selectOnArrow
      />
      <table>
        <caption>{monthTitle(month)}</caption>
        <thead>
          <tr>
            {WEEKDAYS.map((day) => (
              <th key={day} scope="col">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(month).map((week, w) => (
            <tr key={w}>
              {week.map((day, d) => {
                if (day === null) return <td key={d} />;
                const what = marks.get(day);
                const mark = what !== undefined && isDayMark(what) ? what : undefined;
                return (
                  <td key={d}>
                    <button
                      type="button"
                      className={mark ? `day mark-${DAY_MARKS.indexOf(mark)}` : 'day'}
                      aria-label={`${formatGermanDate(day)}: ${mark ? DAY_MARK_LABELS[mark] : 'leer'}`}
                      aria-pressed={mark !== undefined}
                      onClick={() => onChange(tapDay(row, day, chosen))}
                    >
                      <span className="day-number">{Number(day.slice(8))}</span>
                      <span className="day-mark">{mark ? LETTERS[mark] : ''}</span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DayList({ id, columns, row, month, onChange, error }: Props) {
  const list = useRef<HTMLOListElement>(null);
  // The box of an entry just added takes the focus; the one of a removed entry goes to its day.
  const focusAfterChange = useRef<string | undefined>(undefined);
  useEffect(() => {
    const target = focusAfterChange.current;
    if (target === undefined) return;
    focusAfterChange.current = undefined;
    const box = list.current?.querySelector<HTMLInputElement>(`[data-entry="${target}"]`);
    // Without a wage by the hour an empty day has no hours yet: its kind comes first.
    if (box?.disabled) box.closest('.payroll-entry')?.querySelector('select')?.focus();
    else box?.focus();
  }, [row]);
  const kinds = entryKinds(columns);
  const usual = firstHours(columns);
  const days = monthWeeks(month).flatMap((week) => week.filter((day) => day !== null));
  /** Enter and the arrows go from day to day like in a table. */
  const move = (event: KeyboardEvent<HTMLInputElement>) => {
    const step =
      event.key === 'Enter' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const boxes = [
      ...(list.current?.querySelectorAll<HTMLInputElement>('input:not(:disabled)') ?? []),
    ];
    const next = boxes[boxes.indexOf(event.currentTarget) + step];
    next?.focus();
    next?.select();
  };
  const renderEntry = (day: IsoDate, entries: readonly DraftEntry[], keys: string[], i: number) => {
    const entry = entries[i];
    const key = keys[i] ?? '';
    if (!entry) return null;
    const change = (part: Partial<DraftEntry>) =>
      onChange(
        withDay(
          columns,
          row,
          day,
          entries.map((other, o) => (o === i ? { ...other, ...part } : other)),
        ),
      );
    const refused = error?.at === key;
    const date = formatGermanDate(day);
    const filled = entries.length > 1 || entry.hours !== '' || entry.what !== (usual ?? '');
    return (
      <div className="payroll-entry" key={i}>
        {refused && (
          <p className="field-error" role="alert" id={`${id}-entry-error`}>
            {error.text}
          </p>
        )}
        <select
          aria-label={`${date}: Art`}
          value={entry.what}
          onChange={(event) => change({ what: event.target.value })}
        >
          {usual === undefined && <option value="">–</option>}
          {kinds.map((kind) => (
            <option key={kind.id} value={kind.id}>
              {kind.label}
            </option>
          ))}
        </select>
        <span className="payroll-hours">
          <input
            id={`${id}-${key}`}
            data-entry={`${day}/${i}`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            aria-label={`${date}: Stunden`}
            value={entry.hours}
            disabled={entry.what === ''}
            onKeyDown={move}
            onChange={(event) => change({ hours: event.target.value })}
            {...(refused ? { 'aria-invalid': true, 'aria-describedby': `${id}-entry-error` } : {})}
          />{' '}
          Std.
        </span>
        {filled && (
          <button
            type="button"
            className="link"
            aria-label={`${date}: Eintrag entfernen`}
            onClick={() => {
              contentMoved();
              focusAfterChange.current = `${day}/${Math.max(0, i - 1)}`;
              onChange(
                withDay(
                  columns,
                  row,
                  day,
                  entries.filter((_, o) => o !== i),
                ),
              );
            }}
          >
            entfernen
          </button>
        )}
      </div>
    );
  };
  return (
    <ol className="payroll-days" ref={list}>
      {days.map((day) => {
        const entries = entriesOf(columns, row, day);
        const keys = entryKeys(columns, row.rowId, entries);
        const { text, weekend } = dayName(day);
        const open = row.days.some((entry) => entry.date === day);
        return (
          <li key={day} className={weekend ? 'weekend' : undefined}>
            <span className="payroll-day">{text}</span>
            <div>
              {entries.map((_, i) => renderEntry(day, entries, keys, i))}
              {open && (
                <button
                  type="button"
                  className="link"
                  aria-label={`${formatGermanDate(day)}: weiterer Eintrag`}
                  onClick={() => {
                    contentMoved();
                    focusAfterChange.current = `${day}/${entries.length}`;
                    onChange(
                      withDay(columns, row, day, [
                        ...entries,
                        { date: day, what: usual ?? '', hours: '' },
                      ]),
                    );
                  }}
                >
                  weiterer Eintrag
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
