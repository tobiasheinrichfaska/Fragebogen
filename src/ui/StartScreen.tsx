// Start: new questionnaire (latest published version of each form), open a file, delete all data.
import { useRef, useSyncExternalStore } from 'react';
import { APP_CONFIG } from '../config';
import {
  isTestVersion,
  latestForms,
  type FormRegistry,
  type RegisteredForm,
} from '../logic/formRegistry';
import { DRAFT_HASHES } from '../io/bundledForms';
import { offlineStartState, onOfflineStart, openedAsApp } from '../io/webApp';
import { offlineStartNote } from '../logic/webApp';
import { describeValidity } from '../logic/validity';
import { Banner, Card, READING_TEXT } from './common';
import { TEST_AREA } from './testbereich/catalogue';
import { resumeAllowed } from '../logic/resume';

// Only on the hosted app: in a downloaded file a relative link would lead nowhere, and the test
// folder build does not link to itself.
const testLink =
  APP_CONFIG.testAddress !== undefined && !TEST_AREA && location.protocol === 'https:'
    ? APP_CONFIG.testAddress
    : undefined;

interface Props {
  registry: FormRegistry;
  onNew: (form: RegisteredForm) => void;
  onOpen: (file: File) => void;
  /** A file is being read; a scan or photo takes many seconds. */
  reading: boolean;
  onKanzlei: () => void;
  onMasterDataLink: () => void;
  onClearAll: () => void;
}

export function StartScreen({
  registry,
  onNew,
  onOpen,
  reading,
  onKanzlei,
  onMasterDataLink,
  onClearAll,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const latest = latestForms(registry);
  const offlineNote = offlineStartNote(
    openedAsApp(),
    useSyncExternalStore(onOfflineStart, offlineStartState),
  );
  return (
    <>
      {offlineNote !== undefined && <Banner message={{ tone: 'info', text: offlineNote }} />}
      <Card title="Neuer Fragebogen">
        {latest.length === 0 && (
          <p className="muted">Es sind noch keine Formulare veröffentlicht.</p>
        )}
        <ul className="form-list">
          {latest.map((form) => (
            <li key={form.definitionHash}>
              <button type="button" className="primary wide" onClick={() => onNew(form)}>
                {form.definition.title}
              </button>
              <span className="muted">
                Version {form.definition.version}
                {DRAFT_HASHES.has(form.definitionHash)
                  ? ' · Entwurf (nur Vorschau)'
                  : isTestVersion(form.definition.version)
                    ? ' · Testfassung'
                    : ''}
                {describeValidity(form.definition) === undefined
                  ? ''
                  : ` · ${describeValidity(form.definition) ?? ''}`}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Weiterbearbeiten oder prüfen">
        <p>
          Öffnen Sie eine PDF dieser App, einen gespeicherten Zwischenstand oder ein Foto der
          QR-Codes einer ausgedruckten PDF.
        </p>
        <input
          ref={input}
          type="file"
          accept=".pdf,.json,application/pdf,application/json,image/*"
          className="visually-hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onOpen(file);
            event.target.value = '';
          }}
        />
        <button type="button" onClick={() => input.current?.click()}>
          Datei öffnen …
        </button>
        {/* The button stays usable: photos of a print-out may be opened one after the other. */}
        <p role="status" className="muted">
          {reading ? READING_TEXT : ''}
        </p>
      </Card>
      <Card title="Stammdaten-Link">
        <p>
          Angaben zum Betrieb, etwa Firma und Betriebsnummer, in einem Link merken. Als Lesezeichen
          angelegt, sind sie bei jedem neuen Fragebogen schon eingetragen.
        </p>
        <button type="button" onClick={onMasterDataLink}>
          Stammdaten-Link erstellen oder ändern …
        </button>
      </Card>
      <Card title="Kanzlei">
        <p>
          Viele eingegangene Dateien auf einmal prüfen, nach Fragebogen ordnen, zusammenführen und
          als PDF für die Personalakte ausgeben.
        </p>
        <button type="button" onClick={onKanzlei}>
          Eingänge zusammenführen …
        </button>
      </Card>
      <Card title="Ihre Daten bleiben auf diesem Gerät">
        <p>
          {resumeAllowed(location.protocol)
            ? 'Diese Seite sendet keine Daten ins Internet. Einen angefangenen Fragebogen merkt sich dieser Browser, solange er noch nicht als PDF, Zwischenstand oder Link gesichert, geschlossen oder verworfen ist; nach 7 Tagen wird er beim nächsten Öffnen dieser Seite gelöscht. Ergebnis ist eine Datei, die Sie selbst weitergeben.'
            : 'Diese Seite sendet keine Daten ins Internet und speichert nichts im Browser. Ergebnis ist eine Datei, die Sie selbst weitergeben.'}
        </p>
        <button type="button" className="danger" onClick={onClearAll}>
          Alle Daten auf diesem Gerät löschen
        </button>
      </Card>
      {testLink && (
        <p className="muted">
          <a href={testLink}>Testbereich (für Tester)</a>
        </p>
      )}
    </>
  );
}
