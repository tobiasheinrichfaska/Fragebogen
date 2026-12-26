// "Als Link weitergeben" (Tobias 2026-11-05; while something still blocks passing on, since 2026-11-26
// „Zwischenstand als Link“) — on the done screen and, since the test report of
// 2026-11-06, in the overview, so a closed part can be passed on later too. With the screen's
// password (asked when the link is requested, useProtection.tsx — 2026-11-13) the link is encrypted.
import type { ProtectionChoice } from './useProtection';
import { useEffect, useState } from 'react';
import { lockAvailable, lockTransfer } from '../io/transferLock';
import type { Questionnaire } from '../logic/model';
import {
  TRANSFER_FORM_NOT_CARRIED,
  TRANSFER_LINK_INTERIM_TOO_LONG,
  TRANSFER_LINK_LONG,
  TRANSFER_LINK_MESSAGES,
  transferLinkLongNote,
  type TransferLinkResult,
  type TransferOffer,
} from '../logic/transferLink';
import { MasterDataLink } from './MasterDataLink';

/** An encrypted link, with the questionnaire and the password it was made for. */
type Locked = { questionnaire: Questionnaire; password: string } & (
  { result: TransferLinkResult } | { failed: true }
);

export function TransferLinkSection({
  transfer,
  title,
  recipient,
  choice,
  onRequest,
  onLinkCopied,
}: {
  transfer: TransferOffer;
  /** The form's title, for the device's share sheet. */
  title: string;
  /** Who gets the questionnaire next (whatNow); undefined while nobody can be named. */
  recipient: string | undefined;
  /** The screen's „Mit Kennwort schützen?“ answer; undefined until asked (2026-11-13). */
  choice: ProtectionChoice;
  /** Asks the question; the link shows once it is answered. */
  onRequest: () => void;
  onLinkCopied: () => void;
}) {
  const password = choice?.password;
  const [locked, setLocked] = useState<Locked | undefined>();
  const questionnaire = transfer.kind === 'link' ? transfer.questionnaire : undefined;
  const available = lockAvailable();

  useEffect(() => {
    if (questionnaire === undefined || password === undefined || !available) return;
    let current = true;
    lockTransfer(questionnaire, password).then(
      (result) => current && setLocked({ questionnaire, password, result }),
      () => current && setLocked({ questionnaire, password, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [questionnaire, password, available]);

  if (transfer.kind === 'tooLong') {
    return (
      <p className="muted">
        {transfer.interim ? TRANSFER_LINK_INTERIM_TOO_LONG : TRANSFER_LINK_MESSAGES.tooLong}
      </p>
    );
  }
  if (transfer.kind === 'formNotCarried') {
    return <p className="muted">{TRANSFER_FORM_NOT_CARRIED(transfer.interim)}</p>;
  }
  if (transfer.kind !== 'link') return null;
  // Never the link of an earlier state: it would still carry an answer or a draft just discarded.
  const made =
    locked?.password === password && locked?.questionnaire === transfer.questionnaire
      ? locked
      : undefined;
  const tooLong = transfer.interim
    ? TRANSFER_LINK_INTERIM_TOO_LONG
    : TRANSFER_LINK_MESSAGES.tooLong;
  // Tobias 2026-11-26: a Zwischenstand may go on as a link too, sealed or not.
  const label = transfer.interim ? 'Link zum Zwischenstand' : 'Link zur Weitergabe';
  const output = (url: string) => (
    <>
      <MasterDataLink url={url} label={label} shareTitle={title} onCopied={onLinkCopied} />
      {url.length > TRANSFER_LINK_LONG && (
        <p className="muted">{transferLinkLongNote(url.length, transfer.interim)}</p>
      )}
    </>
  );
  return (
    <div className="summary-section">
      <h3>{transfer.interim ? 'Zwischenstand als Link' : 'Als Link weitergeben'}</h3>
      <p className="muted">
        {transfer.interim
          ? 'Noch ist nicht alles abgeschlossen. Mit diesem Link machen Sie oder eine andere Person an diesem Stand weiter – später oder auf einem anderen Gerät, wie mit einem gespeicherten Zwischenstand. Er enthält alle bisherigen Angaben, auch die noch nicht abgeschlossenen – schicken Sie ihn nur an Personen, die weiter ausfüllen sollen. Was noch nicht abgeschlossen ist, bleibt offen; abgeschlossene und unterschriebene Teile gehen unverändert mit.'
          : `Statt der PDF genügt dieser Link: Wer ihn öffnet, bekommt den Fragebogen mit allen bisherigen Teilen, geprüft wie eine eingelesene PDF. Er enthält alle Angaben – schicken Sie ihn nur an${recipient === undefined ? ' die Person, die als Nächstes ausfüllt' : `: ${recipient}`}.`}
        {password !== undefined &&
          ' Geschützt mit dem Kennwort oben: Öffnen kann ihn nur, wer auch das Kennwort hat.'}
      </p>
      {choice === undefined ? (
        <p>
          <button type="button" onClick={onRequest}>
            Link erstellen
          </button>
        </p>
      ) : password === undefined ? (
        output(transfer.url)
      ) : !available || (made !== undefined && 'failed' in made) ? (
        <p className="error-text">{TRANSFER_LINK_MESSAGES.lockUnavailable}</p>
      ) : made === undefined ? (
        <p className="muted">Der Link wird verschlüsselt …</p>
      ) : made.result.ok ? (
        output(`${transfer.base}${made.result.fragment}`)
      ) : (
        <p className="muted">{tooLong}</p>
      )}
    </div>
  );
}
