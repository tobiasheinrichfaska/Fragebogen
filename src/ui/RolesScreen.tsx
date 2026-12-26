// "Wer füllt jetzt aus?" — the overview of the questionnaire: every role with its state, what
// still blocks passing it on and what the recipient still misses.
import { useRef } from 'react';
import {
  blockerLine,
  completenessGaps,
  PASS_ON_TEXTS,
  requirementText,
  transmissionBlockers,
} from '../logic/requirements';
import { whatNow } from '../logic/flowGuide';
import { roleStates, takeOverOffered, type RoleState, type Session } from '../logic/session';
import type { TransferOffer } from '../logic/transferLink';
import { Banner, Card, FormScope, READING_TEXT } from './common';
import { FirstRoleLink, FlowGuideBox, PassOnMessage } from './FlowGuide';
import { useProtection, type MadePdf } from './useProtection';
import { TemplateOffer } from './TemplateOffer';
import { TransferLinkSection } from './TransferLinkSection';

interface Props {
  session: Session;
  onEnter: (role: string) => void;
  onNewVersion: (role: string) => void;
  onReopen: (role: string) => void;
  onDiscardDraft: (role: string) => void;
  onSaveInterim: () => void;
  onTakeOver: (file: File) => void;
  /** A file for the takeover is being read. */
  takingOver: boolean;
  onPdf: (password: string | undefined) => void;
  pdfBusy: boolean;
  /** The PDF of exactly this state, once it has been made and while it is at hand. */
  madePdf: MadePdf | undefined;
  onProtectionChosen: (password: string | undefined) => void;
  onClose: () => void;
  onDiscard: () => void;
  transfer: TransferOffer;
  onLinkCopied: () => void;
  /** „Vorlage erstellen“, where the form allows it. */
  onTemplate?: () => void;
}

const STATE_LABEL: Readonly<Record<RoleState['state'], string>> = {
  missing: 'noch offen',
  draft: 'begonnen, nicht abgeschlossen',
  sealed: 'abgeschlossen',
  signed: 'unterschrieben',
};

// A role that only prefills (Kanzlei in the SEPA-Mandat) is never "offen" (Tobias 2026-11-05).
const PREFILL_LABEL: Readonly<Record<RoleState['state'], string>> = {
  missing: 'nichts vorbelegt (freiwillig)',
  draft: 'Vorbelegung begonnen, nicht abgeschlossen',
  sealed: 'vorbelegt',
  signed: 'vorbelegt',
};

/** A role's state in words; a draft over a completed version is the new one, not that version. */
function stateText({ role, state, version }: RoleState): string {
  const prefills = role.prefills === true;
  if (state === 'draft' && version !== undefined) {
    return `neue ${prefills ? 'Vorbelegung' : 'Fassung'} begonnen, nicht abgeschlossen (abgeschlossen: Fassung ${version})`;
  }
  const label = (prefills ? PREFILL_LABEL : STATE_LABEL)[state];
  return version === undefined ? label : `${label} (Fassung ${version})`;
}

export function RolesScreen(props: Props) {
  const {
    session,
    onEnter,
    onNewVersion,
    onReopen,
    onDiscardDraft,
    onSaveInterim,
    onTakeOver,
    takingOver,
    onPdf,
    pdfBusy,
    madePdf,
    onProtectionChosen,
    onClose,
    onDiscard,
    transfer,
    onLinkCopied,
    onTemplate,
  } = props;
  const input = useRef<HTMLInputElement>(null);
  const protection = useProtection(madePdf, onProtectionChosen);
  const states = roleStates(session);
  const blockers = transmissionBlockers(session.questionnaire, session.form);
  const missing = completenessGaps(session.questionnaire, session.form);
  const link = transfer.kind === 'link';
  const now = whatNow(session, link, blockers, missing);
  const gaps = missing.filter(
    (gap) => !blockers.some((b) => b.code === gap.code && b.role === gap.role),
  );
  const anySealed = states.some((s) => s.state === 'sealed' || s.state === 'signed');
  const anyOpen = takeOverOffered(states);
  return (
    <>
      <Card title="Wer füllt jetzt aus?">
        <FlowGuideBox session={session} link={link} />
        <FirstRoleLink session={session} />
        <p className="muted">
          Wählen Sie Ihre Rolle. Einen abgeschlossenen Teil können Sie zurücknehmen, solange ihn
          noch keine andere Stelle bestätigt hat; danach lässt er sich nur noch als neue Fassung
          ändern.
        </p>
        <ul className="roles">
          {states.map((state) => {
            const note = requirementText(session.form.definition, state.role, state.requirement);
            const { notNeeded } = state;
            return (
              <li key={state.role.id} className={notNeeded ? 'role muted' : 'role'}>
                <div>
                  <strong>{state.role.label}</strong>
                  <span className={`state state-${state.state}`}>
                    {/* Chrome evaluation 2026-11-13 (B12): not "noch offen" when not needed. */}
                    {/* Only once decided: while it depends on another part it is still open. */}
                    {notNeeded && state.requirement.reason !== 'pending'
                      ? 'nicht nötig'
                      : stateText(state)}
                  </span>
                  {note && <p className="muted">{note}</p>}
                </div>
                <div className="role-actions">
                  {(state.state === 'missing' || state.state === 'draft') && !notNeeded && (
                    <button
                      type="button"
                      className="primary"
                      onClick={() => onEnter(state.role.id)}
                    >
                      {state.state === 'draft' ? 'Weitermachen' : `Ich bin: ${state.role.label}`}
                    </button>
                  )}
                  {/* Begun by mistake, a draft blocks the PDF (Tobias 2026-12-24). */}
                  {state.state === 'draft' && (
                    <button
                      type="button"
                      className="danger"
                      onClick={() => onDiscardDraft(state.role.id)}
                    >
                      Entwurf verwerfen
                    </button>
                  )}
                  {(state.state === 'sealed' || state.state === 'signed') && (
                    <>
                      {state.canReopen && (
                        <button type="button" onClick={() => onReopen(state.role.id)}>
                          {state.state === 'signed'
                            ? 'Unterschrift zurücknehmen'
                            : 'Abschluss zurücknehmen'}
                        </button>
                      )}
                      <button type="button" onClick={() => onNewVersion(state.role.id)}>
                        Neue Fassung beginnen
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {anyOpen && (
          <div className="take-over">
            <p className="muted">
              Liegt schon ein anderer Fragebogen mit denselben Angaben vor? Seine Angaben lassen
              sich in die noch offenen Teile übernehmen – nur in Felder, die leer oder nur vorbelegt
              sind, und alles bleibt zu prüfen und zu unterschreiben.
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
                if (file) onTakeOver(file);
                event.target.value = '';
              }}
            />
            <button type="button" onClick={() => input.current?.click()}>
              Angaben aus einer anderen Datei übernehmen …
            </button>
            <p role="status" className="muted">
              {takingOver ? READING_TEXT : ''}
            </p>
          </div>
        )}
      </Card>
      <Card title="Stand">
        {blockers.length > 0 && (
          <Banner
            message={{
              tone: 'warning',
              text: PASS_ON_TEXTS.blocked,
              detail: blockers.map(blockerLine),
            }}
          />
        )}
        {blockers.length === 0 && gaps.length > 0 && (
          <Banner
            message={{
              tone: 'info',
              text: PASS_ON_TEXTS.gaps,
              detail: gaps.map(blockerLine),
            }}
          />
        )}
        {blockers.length === 0 && gaps.length === 0 && (
          <Banner
            message={{
              tone: 'success',
              text: PASS_ON_TEXTS.complete,
              detail: now.lines,
            }}
          />
        )}
        {/* Also with an interim link: its password and „ändern“ stand here (cycle 9). */}
        {((anySealed && blockers.length === 0) || transfer.kind === 'link') && protection.status}
        <div className="nav">
          <button type="button" onClick={onSaveInterim}>
            Zwischenstand speichern
          </button>
          <button
            type="button"
            className="primary"
            disabled={!anySealed || blockers.length > 0}
            aria-disabled={pdfBusy}
            onClick={() => !pdfBusy && protection.withProtection(onPdf)}
          >
            {pdfBusy ? 'PDF wird erstellt …' : 'PDF erstellen'}
          </button>
          <button type="button" className="link" onClick={onClose}>
            Fragebogen schließen
          </button>
          <button type="button" className="link danger" onClick={onDiscard}>
            Fragebogen verwerfen
          </button>
        </div>
        <TransferLinkSection
          transfer={transfer}
          title={session.form.definition.title}
          recipient={now.to?.label}
          choice={protection.choice}
          onRequest={() => protection.withProtection(() => undefined)}
          onLinkCopied={onLinkCopied}
        />
        {anySealed && (
          <PassOnMessage
            session={session}
            to={now.to}
            locked={protection.choice?.password !== undefined}
            link={link}
          />
        )}
        {protection.dialog}
      </Card>
      {onTemplate && (
        // Folded: whoever opens the file of the other station sees it, too.
        <details className="card">
          <summary>Vorlage für weitere Fragebögen</summary>
          <TemplateOffer onTemplate={onTemplate} />
        </details>
      )}
      <Card title="Gültigkeit und Grenzen">
        <FormScope definition={session.form.definition} />
      </Card>
    </>
  );
}
