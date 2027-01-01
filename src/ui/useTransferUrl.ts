// The address of a transfer offer: open at once, or encrypted with the chosen password, which takes the
// browser a moment.
import { useEffect, useState } from 'react';
import { lockAvailable, lockTransfer } from '../io/transferLock';
import type { Questionnaire } from '../logic/model';
import type { TransferLinkResult, TransferOffer } from '../logic/transferLink';

/** An encrypted link, with the questionnaire and the password it was made for. */
type Locked = { questionnaire: Questionnaire; password: string } & (
  { result: TransferLinkResult } | { failed: true }
);

export type TransferUrl =
  | { kind: 'ready'; url: string }
  | { kind: 'busy' }
  | { kind: 'tooLong' }
  /** This browser cannot encrypt. */
  | { kind: 'failed' };

export function useTransferUrl(transfer: TransferOffer, password: string | undefined): TransferUrl {
  const [locked, setLocked] = useState<Locked | undefined>();
  const link = transfer.kind === 'link' ? transfer : undefined;
  const questionnaire = link?.questionnaire;
  const goesOn = link?.goesOn;
  const available = lockAvailable();

  useEffect(() => {
    if (questionnaire === undefined || password === undefined || !available) return;
    let current = true;
    lockTransfer(questionnaire, password, goesOn).then(
      (result) => current && setLocked({ questionnaire, password, result }),
      () => current && setLocked({ questionnaire, password, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [questionnaire, goesOn, password, available]);

  if (link === undefined) return { kind: 'tooLong' };
  if (password === undefined) return { kind: 'ready', url: link.url };
  if (!available) return { kind: 'failed' };
  // Never the link of an earlier state: it would still carry an answer or a draft just discarded.
  if (locked?.password !== password || locked.questionnaire !== questionnaire) {
    return { kind: 'busy' };
  }
  if ('failed' in locked) return { kind: 'failed' };
  return locked.result.ok
    ? { kind: 'ready', url: `${link.base}${locked.result.fragment}` }
    : { kind: 'tooLong' };
}
