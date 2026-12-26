// „So läuft es ab“ (overview, and before the first question when a link leads straight into a part),
// „Was jetzt zu tun ist“ (done screen) and the text for the message — Tobias 2026-12-26; what they
// say comes from logic/flowGuide.ts.
import { useId, useState } from 'react';
import { APP_CONFIG } from '../config';
import { flowGuide, messageFor, type GuideStep, type WhatNow } from '../logic/flowGuide';
import { masterDataLinkBase } from '../logic/masterDataLink';
import { allPartsDone, type Session } from '../logic/session';
import { copyFeedback, keyedLines, type CopyState } from './fieldKinds';

const STEP_STATE: Readonly<Record<GuideStep['state'], string>> = {
  done: 'erledigt',
  now: 'jetzt dran',
  later: '',
};

/** The way of the questionnaire in steps, the present one marked. */
export function FlowSteps({ session, link }: { session: Session; link: boolean }) {
  const { steps, notes } = flowGuide(session, allPartsDone(session), link);
  return (
    <>
      <ol className="guide-steps">
        {steps.map((step, i) => (
          <li
            key={i}
            className={`guide-${step.state}`}
            aria-current={step.state === 'now' ? 'step' : undefined}
          >
            <strong>{step.who}:</strong> {step.what}
            {step.state !== 'later' && (
              <>
                {' '}
                <span className="guide-state">{STEP_STATE[step.state]}</span>
              </>
            )}
          </li>
        ))}
      </ol>
      {keyedLines(notes).map(({ key, line }) => (
        <p key={key} className="muted">
          {line}
        </p>
      ))}
    </>
  );
}

/** The box on the overview. */
export function FlowGuideBox({ session, link }: { session: Session; link: boolean }) {
  const id = useId();
  return (
    <section className="guide" aria-labelledby={id}>
      <h3 id={id}>So läuft es ab</h3>
      <FlowSteps session={session} link={link} />
    </section>
  );
}

/** The text that goes with the PDF or link, folded, to copy into a message. */
export function PassOnMessage({
  session,
  to,
  locked,
  link,
}: {
  session: Session;
  to: WhatNow['to'];
  locked: boolean;
  /** Whether a link is offered here; else only the PDF is spoken of. */
  link: boolean;
}) {
  const [copied, setCopied] = useState<CopyState | undefined>();
  if (to === undefined) return null;
  // Only an address that opens elsewhere too, never a path on this computer.
  const base = masterDataLinkBase(location.href, APP_CONFIG.appAddress).split('?')[0] ?? '';
  const app = base.startsWith('https:') ? base : undefined;
  const text = messageFor(session.form.definition, to, app, locked, link);
  const feedback = copyFeedback(copied, text);
  return (
    <details className="pass-on-message">
      <summary>Text für Ihre Nachricht an: {to.label}</summary>
      <p className="muted">
        Zum Kopieren in die E-Mail oder den Messenger, mit dem Sie die PDF
        {link ? ' oder den Link' : ''} verschicken. Er enthält keine Angaben aus dem Fragebogen.
      </p>
      <textarea
        readOnly
        rows={12}
        value={text}
        aria-label={`Text für Ihre Nachricht an: ${to.label}`}
        onFocus={(event) => event.target.select()}
      />
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(text).then(
            () => setCopied({ text, outcome: 'ok' }),
            () => setCopied({ text, outcome: 'manual' }),
          );
        }}
      >
        Text kopieren
      </button>
      <p role="status" className="muted">
        {feedback === 'ok'
          ? 'Text kopiert.'
          : feedback === 'manual'
            ? 'Bitte markieren und kopieren.'
            : ''}
      </p>
    </details>
  );
}
