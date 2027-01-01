// Kanzlei: hand-over to the payroll program — Erfassungsblatt in the order of its masks (screen and
// PDF for the Personalakte) and the master-data import file (only in builds with a local mapping,
// config/export.local.json). What only the Kanzlei knows it enters here per questionnaire.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { downloadFile } from '../io/files';
import { MODE_TEXT } from '../io/sheetPdf';
import {
  checkExportMapping,
  EMPLOYEE_MODES,
  type EmployeeMode,
  type ExportMapping,
} from '../logic/exportMapping';
import { importFileName } from '../logic/fileNames';
import {
  answersBeside,
  buildLugImport,
  inputsInUse,
  inputText,
  neededInputs,
  proposedMode,
  type EnteredInput,
  type NeededInput,
  type SheetRow,
  type TypedInput,
} from '../logic/lugImport';
import type { FormDefinition, Questionnaire } from '../logic/model';
import { encodeWindows1252 } from '../logic/windows1252';
import { Banner, type BannerMessage } from './common';
import { createSheetPdf } from './pdfActions';
import { SearchSelect } from './SearchSelect';
import { giveFocus } from './strayClicks';

interface Props {
  questionnaire: Questionnaire;
  definition: FormDefinition;
  mapping: ExportMapping;
  /** Undefined until something was typed. */
  entries: HandOverEntries | undefined;
  onEntries: (entries: HandOverEntries) => void;
}

/**
 * What the Kanzlei typed for the hand-over; kept by the station, because a card without a
 * questionnaire (an open conflict) shows no hand-over (audit 2026-12-25).
 */
export interface HandOverEntries {
  mandant: string;
  employeeNumber: string;
  mode?: EmployeeMode;
  /** The Kanzlei inputs of the mapping by id. */
  inputs: Readonly<Record<string, EnteredInput>>;
}

const NO_ENTRIES: HandOverEntries = { mandant: '', employeeNumber: '', inputs: {} };

const MODE_HELP: Readonly<Record<EmployeeMode, string>> = {
  neu: 'Die Datei legt den Mitarbeiter mit dieser Nummer an.',
  vorhanden:
    'Die Datei wählt den Mitarbeiter mit dieser Nummer aus und ergänzt ihn, z. B. nach dem Import der Sofortmeldung. Sie legt keinen neuen an.',
};

export function LugExport({
  questionnaire,
  definition,
  mapping,
  entries = NO_ENTRIES,
  onEntries,
}: Props) {
  const { mandant, employeeNumber, inputs: typed } = entries;
  const proposed = useMemo(
    () => proposedMode(questionnaire, definition, mapping),
    [questionnaire, definition, mapping],
  );
  const mode = entries.mode ?? proposed;
  const beside = useMemo(
    () => answersBeside(questionnaire, definition, mapping),
    [questionnaire, definition, mapping],
  );
  const entered = useMemo(() => inputsInUse(typed, beside), [typed, beside]);
  const setInput = (id: string, text: string) =>
    onEntries({ ...entries, inputs: { ...typed, [id]: { text, beside: beside[id] ?? '' } } });
  /** What was typed for an answer a newer version changed. */
  const outdated = (id: string) => (entered[id] === undefined ? typed[id]?.text.trim() : undefined);
  const [showSheet, setShowSheet] = useState(false);
  // Locked while the sheet is written, so a double click does not write two (audit 2026-12-24).
  const [writing, setWriting] = useState(false);
  // Only for the questionnaire and the entries it was written from: „Teilen“ would hand out a sheet
  // with the old number (audit 2026-12-24). Compared by content: every file read in makes a new
  // object of an unchanged questionnaire (audit 2026-12-25).
  const [written, setWritten] = useState<{ from: string; message: BannerMessage } | undefined>();
  const from = useMemo(() => JSON.stringify([questionnaire, entries]), [questionnaire, entries]);
  // What the safety question was asked for: a change ends it for good, else it came back by itself
  // while a number was typed anew (audit 2026-12-25).
  const [askedFor, setAskedFor] = useState<string | undefined>();
  if (askedFor !== undefined && askedFor !== from) setAskedFor(undefined);
  const asking = askedFor === from;
  // The question takes the focus when it opens and gives it back when it goes (audit 2026-12-24).
  const fileButton = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLDivElement>(null);
  const questionId = useId();
  useEffect(() => {
    if (!asking) return;
    // The focus may scroll its answers under the pointer of a double click.
    giveFocus(question.current?.querySelector('button'));
  }, [asking]);
  const endQuestion = () => {
    // The page gets shorter: at its end „Erfassungsblatt als PDF“ slipped under the pointer (audit
    // 2026-12-25).
    giveFocus(fileButton.current);
    setAskedFor(undefined);
  };
  const unfit = useMemo(() => checkExportMapping(mapping, definition), [mapping, definition]);
  const inputs = useMemo(
    () => neededInputs(questionnaire, definition, mapping, entered),
    [questionnaire, definition, mapping, entered],
  );
  const result = useMemo(
    () =>
      buildLugImport(questionnaire, definition, mapping, {
        mandantennummer: mandant,
        ...(employeeNumber.trim() ? { mitarbeiternummer: employeeNumber } : {}),
        ...(mode === undefined ? {} : { mode }),
        inputs: entered,
      }),
    [questionnaire, definition, mapping, mandant, employeeNumber, mode, entered],
  );

  const banner = written?.from === from ? written.message : undefined;
  const setBanner = (message: BannerMessage | undefined) =>
    setWritten(message && { from, message });

  if (unfit.length > 0) {
    return (
      <Banner
        message={{
          tone: 'error',
          text: `Die Zuordnung für ${mapping.title} passt nicht zu dieser Formularfassung:`,
          detail: unfit.map((issue) => `${issue.path}: ${issue.message}`),
        }}
      />
    );
  }

  const download = () => {
    if (result.text === undefined) return;
    // Values with such characters are left out before (lugImport.ts); this is the last guard.
    const encoded = encodeWindows1252(result.text);
    if (!encoded.ok) {
      setBanner({
        tone: 'error',
        text: 'Diese Zeichen kann die Importdatei (Windows-1252) nicht darstellen:',
        detail: encoded.unsupported.map((c) => `„${c}“`),
      });
      return;
    }
    // The message of an earlier refusal goes; that of a sheet may hold its only copy (2026-12-25).
    if (banner?.tone === 'error') setBanner(undefined);
    endQuestion();
    downloadFile(
      importFileName(mapping.target, mandant.trim(), result.employee.number),
      encoded.bytes,
      'text/plain',
    );
  };

  const sheetPdf = async () => {
    if (writing) return;
    setWriting(true);
    try {
      // Paint „PDF wird erstellt …“ before the work blocks the page.
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      setBanner(
        await createSheetPdf({
          questionnaire,
          definition,
          mapping,
          result,
          inputs,
          mandant: mandant.trim(),
          ...(mode === undefined ? {} : { mode }),
        }),
      );
    } finally {
      setWriting(false);
    }
  };

  const { employee } = result;
  return (
    <div className="export">
      <h3>Übergabe an {mapping.title}</h3>
      <div className="export-numbers">
        <label>
          Mandantennummer
          <input
            value={mandant}
            inputMode="numeric"
            autoComplete="off"
            onChange={(event) => onEntries({ ...entries, mandant: event.target.value })}
          />
        </label>
        <label>
          Mitarbeiternummer
          <input
            value={employeeNumber}
            inputMode="numeric"
            autoComplete="off"
            placeholder={employee.source === 'form' ? `laut Fragebogen: ${employee.number}` : ''}
            onChange={(event) => onEntries({ ...entries, employeeNumber: event.target.value })}
          />
          {employee.source === 'none' && (
            <span className="error-text">Im Fragebogen nicht angegeben – bitte eintragen.</span>
          )}
        </label>
      </div>
      <fieldset className="export-mode">
        <legend>Mitarbeiter in {mapping.title}</legend>
        {EMPLOYEE_MODES.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name={`mode-${questionnaire.questionnaireId}-${mapping.title}`}
              checked={mode === option}
              onChange={() => onEntries({ ...entries, mode: option })}
            />
            {MODE_TEXT[option]}
          </label>
        ))}
        {entries.mode === undefined && proposed !== undefined && (
          <p className="link-note">
            Vorgeschlagen, weil sich laut Fragebogen ein bestehendes Arbeitsverhältnis ändert.
          </p>
        )}
        {mode && <p className="muted">{MODE_HELP[mode]}</p>}
        <p className="muted">
          Bitte in {mapping.title} vergleichen: Mitarbeiter {employee.number || '–'} ist{' '}
          {[employee.name, employee.firstName].filter(Boolean).join(', ') || '–'}
          {employee.start ? `, Eintritt ${employee.start}` : ''}.
        </p>
      </fieldset>
      {inputs.length > 0 && (
        <div className="export-inputs">
          {inputs.map((needed) => (
            <div key={needed.input.id} className="export-input">
              <span id={`input-${needed.input.id}`}>{needed.input.label}</span>
              {needed.input.options ? (
                <InputPicker
                  needed={needed}
                  onValue={(value) => setInput(needed.input.id, value)}
                />
              ) : (
                <input
                  value={entered[needed.input.id] ?? needed.value}
                  inputMode="numeric"
                  autoComplete="off"
                  aria-labelledby={`input-${needed.input.id}`}
                  onChange={(event) => setInput(needed.input.id, event.target.value)}
                />
              )}
              {needed.context.map((c) => (
                <span key={c.label} className="muted">
                  {c.label}: {c.value}
                </span>
              ))}
              {needed.input.help && <span className="muted">{needed.input.help}</span>}
              {needed.problem && <span className="error-text">{needed.problem}</span>}
              {outdated(needed.input.id) && (
                <span className="error-text">
                  Ihr Eintrag „{outdated(needed.input.id)}“ gehörte zu einer früheren Angabe im
                  Fragebogen und gilt nicht mehr – bitte prüfen.
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {result.blocking.length > 0 && (
        <Banner
          message={{ tone: 'warning', text: 'Noch keine Importdatei:', detail: result.blocking }}
        />
      )}
      {result.problems.length > 0 && (
        <Banner
          message={{
            tone: 'warning',
            text: `Nicht übertragen – bitte in ${mapping.title} selbst erfassen:`,
            detail: result.problems,
          }}
        />
      )}
      {result.notes.length > 0 && (
        <Banner
          message={{
            tone: 'info',
            text: 'Übertragen, bitte im Importprotokoll prüfen:',
            detail: result.notes,
          }}
        />
      )}
      {result.checks.length > 0 && (
        <Banner
          message={{
            tone: 'warning',
            text: 'Vorschläge der App im Erfassungsblatt – bitte prüfen:',
            detail: result.checks,
          }}
        />
      )}
      {result.stays.length > 0 && (
        <Banner
          message={{
            tone: 'warning',
            text: `Frühere Einträge beendet die Datei nicht – falls vorhanden, bitte in ${mapping.title} von Hand prüfen und beenden:`,
            detail: result.stays,
          }}
        />
      )}
      {banner && <Banner message={banner} />}
      <div className="nav">
        <button type="button" onClick={() => setShowSheet(!showSheet)}>
          {showSheet ? 'Erfassungsblatt schließen' : 'Erfassungsblatt ansehen'}
        </button>
        <button type="button" aria-disabled={writing} onClick={() => void sheetPdf()}>
          {writing ? 'PDF wird erstellt …' : 'Erfassungsblatt als PDF'}
        </button>
        <button
          ref={fileButton}
          type="button"
          className="primary"
          disabled={result.text === undefined}
          onClick={() => setAskedFor(from)}
        >
          Importdatei herunterladen
        </button>
      </div>
      {asking && result.text !== undefined && result.confirm && (
        <div
          ref={question}
          className="safety-question"
          role="alertdialog"
          aria-label="Sicherheitsfrage"
          aria-describedby={questionId}
        >
          <p id={questionId}>
            <strong>Sicherheitsfrage:</strong> {result.confirm}
          </p>
          <div className="nav">
            <button type="button" onClick={endQuestion}>
              Abbrechen
            </button>
            <button type="button" className="primary" onClick={download}>
              Ja, geprüft – Datei herunterladen
            </button>
          </div>
        </div>
      )}
      {(mapping.howTo ?? []).map((step) => (
        <p key={step} className="muted">
          {step}
        </p>
      ))}
      {showSheet && (
        <table className="sheet">
          <thead>
            <tr>
              <th>Feld</th>
              <th>Wert</th>
            </tr>
          </thead>
          <tbody>
            {result.sheet.map((row, i) => (
              <SheetRowView
                key={`${row.mask}|${row.field}|${i}`}
                row={row}
                first={result.sheet[i - 1]?.mask !== row.mask}
              />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** A Kanzlei input with a list: search by name or number; with `digits` any fitting number goes. */
function InputPicker({
  needed,
  onValue,
}: {
  needed: NeededInput;
  onValue: (value: string) => void;
}) {
  const options = needed.input.options ?? [];
  const [typed, setTyped] = useState<TypedInput | undefined>();
  return (
    <SearchSelect
      options={options}
      text={inputText(needed, typed)}
      labelledBy={`input-${needed.input.id}`}
      show={(option) => `${option.value} – ${option.label}`}
      placeholder={
        needed.input.digits
          ? 'Name suchen oder Nummer eintippen'
          : 'Tippen, um die Liste zu filtern'
      }
      onText={(text) => {
        setTyped({ text, value: text });
        // Text that is neither an entry nor a fitting number is named at the box and blocks the file.
        onValue(text);
      }}
      onPick={(option) => {
        setTyped({ text: `${option.value} – ${option.label}`, value: option.value });
        onValue(option.value);
      }}
    />
  );
}

function SheetRowView({ row, first }: { row: SheetRow; first: boolean }) {
  return (
    <>
      {first && (
        <tr className="sheet-mask">
          <th colSpan={2}>{row.mask.split('|').join(' › ')}</th>
        </tr>
      )}
      <tr>
        <td>{row.field}</td>
        <td>
          {row.problem ? <span className="muted">– ({row.problem})</span> : row.value || '–'}
          {row.note && <span className="muted"> · Hinweis: {row.note}</span>}
        </td>
      </tr>
    </>
  );
}
