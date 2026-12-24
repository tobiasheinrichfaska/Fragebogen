// What a step has typed but not yet answered (Chrome evaluation 2026-11-13, B1): the links that
// leave a step — "Zur Zusammenfassung …", "Unterbrechen …" — first take it over, as "Weiter" does,
// instead of dropping it without a word. A refused input keeps the person on the step with its
// message. The app frame learns from the step whether such input is there (audit 2026-12-24): it asks
// before the page closes or another questionnaire takes its place.
import { useEffect, useRef, type RefObject } from 'react';
import type { Session } from '../logic/session';

/** Takes the step's input over; undefined when it was refused (the step shows why). */
export type CommitPending = () => Session | undefined;
export type PendingRef = RefObject<CommitPending | undefined>;

export function usePendingRef(): PendingRef {
  return useRef<CommitPending | undefined>(undefined);
}

/** The active step offers its commit to the screen that holds the links. */
export function usePendingCommit(pendingRef: PendingRef | undefined, commit: CommitPending): void {
  useEffect(() => {
    if (!pendingRef) return;
    pendingRef.current = commit;
    return () => {
      if (pendingRef.current === commit) pendingRef.current = undefined;
    };
  });
}

/** Tells the app frame whether a step or form holds typed input; none once it is gone. */
export function useTyped(onTyped: (typed: boolean) => void, typed: boolean): void {
  useEffect(() => {
    onTyped(typed);
    return () => onTyped(false);
  }, [onTyped, typed]);
}

/** What is lost with typed entries of the Stammdaten-Link form; the question itself follows. */
export const LINK_TYPED_LOST =
  'Ihre Eingaben zum Stammdaten-Link gehen verloren; der Link ist so noch nicht kopiert.';
