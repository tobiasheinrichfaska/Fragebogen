// „Als Link speichern“ on every page of a questionnaire (Tobias 2027-01-01: „dass der Fragebogen
// jederzeit mit einem Link gespeichert werden kann“): the password question once, then the link of this
// moment. It opens where the part goes on. Nothing of it stands in the address bar by itself: every
// answer would end up in the browser's history.
import { useLayoutEffect, useRef, useState } from 'react';
import {
  TRANSFER_FORM_NOT_CARRIED,
  TRANSFER_LINK_INTERIM_TOO_LONG,
  TRANSFER_LINK_LONG,
  TRANSFER_LINK_MESSAGES,
  transferLinkLongNote,
  type TransferOffer,
} from '../logic/transferLink';
import { useModalDialog } from './focus';
import { MasterDataLink } from './MasterDataLink';
import { ProtectionDialog } from './ProtectionDialog';
import { giveFocus } from './strayClicks';
import type { ProtectionChoice } from './useProtection';
import { useTransferUrl } from './useTransferUrl';

interface Props {
  transfer: TransferOffer;
  /** The form's title, for the device's share sheet. */
  title: string;
  /** On the signature page: what is drawn or typed there is in no link. */
  signing: boolean;
  /** Whether to protect it, asked once per questionnaire. */
  choice: ProtectionChoice;
  onChoice: (choice: { password?: string }) => void;
  onCopied: () => void;
  /** The way out where no link can be made. */
  onSaveInterim: () => void;
  onClose: () => void;
}

export function SaveLinkDialog(props: Props) {
  const { transfer, choice, onChoice, onClose } = props;
  const [changing, setChanging] = useState(false);
  const question = useRef<HTMLDialogElement>(null);
  if (transfer.kind === 'link' && (choice === undefined || changing)) {
    return (
      <ProtectionDialog
        ref={question}
        current={choice}
        onCancel={choice === undefined ? onClose : () => setChanging(false)}
        onChoose={(chosen) => {
          setChanging(false);
          onChoice(chosen);
        }}
      />
    );
  }
  return <LinkDialog {...props} onChange={() => setChanging(true)} />;
}

function LinkDialog({
  transfer,
  title,
  signing,
  choice,
  onCopied,
  onSaveInterim,
  onClose,
  onChange,
}: Props & { onChange: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const password = choice?.password;
  const made = useTransferUrl(transfer, password);
  useModalDialog(ref);
  // Begins at „Kopieren“, not in the box with the link; where there is none yet, at the heading.
  const ready = made.kind === 'ready';
  useLayoutEffect(() => {
    const link = ref.current?.querySelector<HTMLElement>('.saved-link button');
    giveFocus(link ?? ref.current?.querySelector('h2'));
  }, [ready]);
  const problem =
    transfer.kind === 'formNotCarried'
      ? TRANSFER_FORM_NOT_CARRIED(true)
      : made.kind === 'failed'
        ? TRANSFER_LINK_MESSAGES.lockUnavailable
        : made.kind === 'tooLong'
          ? TRANSFER_LINK_INTERIM_TOO_LONG
          : undefined;
  return (
    <dialog
      ref={ref}
      className="password-dialog"
      aria-labelledby="save-link-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="save-link-title" tabIndex={-1}>
        Als Link speichern
      </h2>
      {problem === undefined ? (
        <>
          <p>
            Kopieren Sie den Link und heben Sie ihn auf, zum Beispiel in einer Mail an sich selbst.
            Er öffnet den Fragebogen an dieser Stelle, auch auf einem anderen Gerät.
          </p>
          {made.kind === 'ready' ? (
            <div className="saved-link">
              <MasterDataLink
                url={made.url}
                label="Link zum Weitermachen"
                copiedText="Link kopiert. Fügen Sie ihn jetzt dort ein, wo Sie ihn aufheben."
                shareTitle={title}
                onCopied={onCopied}
              />
            </div>
          ) : (
            <p className="muted">Der Link wird verschlüsselt …</p>
          )}
          <p>
            <strong>Er hält den Stand von jetzt fest.</strong> Was Sie danach ausfüllen, steht erst
            in einem neuen Link.
            {signing && ' Eine begonnene Unterschrift geht nicht mit.'}
          </p>
          {password !== undefined && (
            <div className="password-field">
              <MasterDataLink url={password} label="Kennwort" copiedText="Kennwort kopiert." />
            </div>
          )}
          <p className="muted">
            {password === undefined
              ? 'Ohne Kennwort: Wer den Link hat, sieht alle bisherigen Angaben.'
              : 'Der Link öffnet sich nur mit diesem Kennwort. Bitte getrennt aufheben; die App merkt es sich nicht.'}{' '}
            <button type="button" className="link" onClick={onChange}>
              ändern
            </button>
          </p>
          {made.kind === 'ready' && made.url.length > TRANSFER_LINK_LONG && (
            <p className="muted">{transferLinkLongNote(made.url.length, true)}</p>
          )}
        </>
      ) : (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
      <div className="nav">
        {problem !== undefined && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onSaveInterim();
            }}
          >
            Zwischenstand speichern
          </button>
        )}
        <button type="button" className="primary" onClick={onClose}>
          Zurück zum Fragebogen
        </button>
      </div>
    </dialog>
  );
}

/** The button itself, in the same words on every page. */
export function SaveLinkButton({ onSave }: { onSave: () => void }) {
  return (
    <button type="button" className="save-link" onClick={onSave}>
      Als Link speichern
    </button>
  );
}
