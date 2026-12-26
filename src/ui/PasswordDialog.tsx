// Asks for the password of a protected PDF (Tobias 2026-11-06) while a file is read — on the start
// page, for a takeover and in the Kanzlei inbox, there of a pasted link too (2026-12-26). A modal <dialog>, so it shows wherever the page is
// scrolled; Esc or "Abbrechen" leaves the file unopened.
import { useRef, useState } from 'react';
import { useModalDialog } from './focus';

export function PasswordDialog({
  fileName,
  wrong,
  link,
  onDone,
}: {
  fileName: string;
  wrong: boolean;
  link: boolean;
  onDone: (password: string | undefined) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState('');
  useModalDialog(ref);
  return (
    <dialog
      ref={ref}
      className="password-dialog"
      aria-labelledby="pdf-password-title"
      onCancel={(event) => {
        event.preventDefault();
        onDone(undefined);
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onDone(typed);
        }}
      >
        <h2 id="pdf-password-title">{link ? 'Geschützter Link' : 'Geschützte PDF'}</h2>
        <p>
          „{fileName}“ ist mit einem Kennwort geschützt. Das Kennwort haben Sie getrennt{' '}
          {link ? 'vom Link' : 'von der Datei'} bekommen, zum Beispiel am Telefon oder per SMS.
        </p>
        <label className="master-question" htmlFor="pdf-password">
          Kennwort
        </label>
        <input
          id="pdf-password"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        {wrong && (
          <p className="field-error" role="alert">
            Das Kennwort passt nicht zu {link ? 'diesem Link' : 'dieser PDF'}. Bitte prüfen Sie es
            und geben Sie es noch einmal ein.
          </p>
        )}
        <div className="nav">
          <button type="button" onClick={() => onDone(undefined)}>
            Abbrechen
          </button>
          <button type="submit" className="primary">
            Öffnen
          </button>
        </div>
      </form>
    </dialog>
  );
}
