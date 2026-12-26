// The button row of an interview step: back, skip, on — the same places on every step.
import { onSamePage, type InterviewStep } from '../logic/interview';
import { nextChoice, nextStep, previousStep, skipToMissing, type Session } from '../logic/session';

export function Nav({
  session,
  steps,
  onSession,
  onBack,
  onNext,
  onSkip,
  onDefer,
  deferSlot = false,
  nextDisabled,
}: {
  steps: readonly InterviewStep[];
  session: Session;
  onSession: (s: Session) => void;
  /** "Zurück" of a step that takes its typed input over first. */
  onBack?: () => void;
  onNext?: () => void;
  /** Like onNext, but ends at the next missing answer (the step commits its input first). */
  onSkip?: () => void;
  /** "Vorerst überspringen" — while the question has no answer, or only a preselected one. */
  onDefer?: () => void;
  /** Keep the place of "Vorerst überspringen" while it is not offered. */
  deferSlot?: boolean;
  nextDisabled?: boolean;
}) {
  const current = steps.find((step) => step.key === session.stepKey);
  const first = steps[0] !== undefined && onSamePage(current, steps[0]);
  const choice = nextChoice(session, steps);
  return (
    <div className="nav">
      <button
        type="button"
        className="back"
        disabled={first}
        onClick={onBack ?? (() => onSession(previousStep(session)))}
      >
        Zurück
      </button>
      {onDefer ? (
        <button type="button" onClick={onDefer}>
          Vorerst überspringen
        </button>
      ) : (
        deferSlot && (
          // Holds the place once something is typed: on a phone „Weiter“ moved up under the finger
          // (Chrome evaluation 2026-11-13, B24).
          <button type="button" className="slot" disabled aria-hidden="true" tabIndex={-1}>
            Vorerst überspringen
          </button>
        )
      )}
      <button
        type="button"
        className="primary"
        disabled={nextDisabled}
        onClick={onNext ?? (() => onSession(nextStep(session)))}
      >
        {choice.backToSummary ? 'Zurück zur Zusammenfassung' : 'Weiter'}
      </button>
      {choice.skip && (
        <button
          type="button"
          disabled={nextDisabled}
          onClick={onSkip ?? (() => onSession(skipToMissing(session)))}
        >
          {choice.skip.kind === 'summary' ? 'Zur Zusammenfassung' : 'Zur nächsten fehlenden Angabe'}
        </button>
      )}
    </div>
  );
}
