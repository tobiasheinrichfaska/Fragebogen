// Kanzlei: the monthly report as a file for the payroll program (logic/payrollImport.ts). Only in
// builds with the local description of its lines (config/monatswerte.local.json).
import { useMemo, useState } from 'react';
import { downloadFile } from '../io/files';
import { monthFileName } from '../logic/fileNames';
import type { FormDefinition, Questionnaire } from '../logic/model';
import type { PayrollFormat } from '../logic/payrollFormat';
import {
  ADVISOR,
  CLIENT,
  payrollDescription,
  payrollImport,
  type PayrollEntries,
  type PayrollFile,
} from '../logic/payrollImport';
import { encodeWindows1252 } from '../logic/windows1252';
import { Banner } from './common';

/** What the Kanzlei typed for one report; the adviser number is kept for all of them. */
export type MonthEntries = Omit<PayrollEntries, 'advisor'>;

const NO_ENTRIES: MonthEntries = { numbers: {} };

interface Props {
  questionnaire: Questionnaire;
  definition: FormDefinition;
  format: PayrollFormat;
  advisor: string;
  onAdvisor: (advisor: string) => void;
  /** Undefined until something was typed. */
  entries: MonthEntries | undefined;
  onEntries: (entries: MonthEntries) => void;
}

export function PayrollImportCard({
  questionnaire,
  definition,
  format,
  advisor,
  onAdvisor,
  entries = NO_ENTRIES,
  onEntries,
}: Props) {
  const [showLines, setShowLines] = useState(false);
  const result = useMemo(
    () => payrollImport(questionnaire, definition, format, { ...entries, advisor }),
    [questionnaire, definition, format, entries, advisor],
  );
  const { files } = result;
  const type = (key: string, value: string) => {
    if (key === ADVISOR) onAdvisor(value);
    else if (key === CLIENT) onEntries({ ...entries, client: value });
    else onEntries({ ...entries, numbers: { ...entries.numbers, [key]: value } });
  };
  /** The program reads Windows-1252; numbers and its own names always fit into it. */
  const save = (name: string, text: string) => {
    const encoded = encodeWindows1252(text);
    if (encoded.ok) downloadFile(name, encoded.bytes, 'text/plain');
  };
  const client = result.numbers.find(({ key }) => key === CLIENT)?.value.trim() ?? '';

  return (
    <div className="export">
      <h3>Monatswerte an {format.title}</h3>
      {files.length === 0 && <p>Diese Meldung enthält keine Werte für eine Importdatei.</p>}
      {result.numbers.length > 0 && (
        <div className="export-inputs">
          {result.numbers.map(({ key, label, value, help, problem }) => (
            <label key={key} className="export-input">
              {label}
              <input
                value={value}
                inputMode="decimal"
                autoComplete="off"
                onChange={(event) => type(key, event.target.value)}
              />
              {help !== undefined && <span className="muted">{help}</span>}
              {problem !== undefined && <span className="error-text">{problem}</span>}
            </label>
          ))}
        </div>
      )}
      {result.blocking.length > 0 && (
        <Banner
          message={{ tone: 'warning', text: 'Noch keine Importdatei:', detail: result.blocking }}
        />
      )}
      {result.left.length > 0 && (
        <Banner
          message={{
            tone: 'warning',
            text: `Nicht in der Datei – bitte in ${format.title} selbst erfassen oder prüfen:`,
            detail: result.left,
          }}
        />
      )}
      {result.notes.length > 0 && (
        <Banner message={{ tone: 'info', text: 'Bitte beachten:', detail: result.notes }} />
      )}
      {files.length > 0 && (
        <>
          <div className="nav">
            <button type="button" onClick={() => setShowLines(!showLines)}>
              {showLines ? 'Werte schließen' : 'Werte ansehen'}
            </button>
            {files.map((file) => (
              <button
                key={file.late ? 'late' : 'month'}
                type="button"
                className="primary"
                disabled={file.text === undefined}
                onClick={() =>
                  file.text !== undefined &&
                  save(monthFileName(format.target, client, file.month), file.text)
                }
              >
                {file.late ? 'Nachträge' : 'Importdatei'} {file.month}
              </button>
            ))}
          </div>
          {showLines && files.map((file) => <Lines key={String(file.late)} file={file} />)}
          {format.howTo.monthly.map((step) => (
            <p key={step} className="muted">
              {step}
            </p>
          ))}
          <details>
            <summary>Zum ersten Mal: Formatbeschreibung</summary>
            {format.howTo.once.map((step) => (
              <p key={step} className="muted">
                {step}
              </p>
            ))}
            <button
              type="button"
              onClick={() => save(format.description.file, payrollDescription(format))}
            >
              Formatbeschreibung herunterladen
            </button>
          </details>
        </>
      )}
    </div>
  );
}

/** The lines of a file as people read them, one block per person. */
function Lines({ file }: { file: PayrollFile }) {
  return (
    <table className="sheet">
      <caption>
        {file.late ? 'Nachträge' : 'Werte'} für {file.month}
      </caption>
      <thead>
        <tr>
          <th>Lohnart oder Fehltag</th>
          <th>Wert</th>
          <th>Satz</th>
        </tr>
      </thead>
      <tbody>
        {file.lines.map((line, i) => (
          <FileLine key={i} line={line} first={file.lines[i - 1]?.person !== line.person} />
        ))}
      </tbody>
    </table>
  );
}

function FileLine({ line, first }: { line: PayrollFile['lines'][number]; first: boolean }) {
  return (
    <>
      {first && (
        <tr className="sheet-mask">
          <th colSpan={3}>{line.person}</th>
        </tr>
      )}
      <tr>
        <td>{[line.day, line.what].filter(Boolean).join(' ')}</td>
        <td>{line.value || '–'}</td>
        <td>{line.rate || '–'}</td>
      </tr>
    </>
  );
}
