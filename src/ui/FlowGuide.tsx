// „So läuft es ab“ (overview, and before the first question when a link leads straight into a part),
// „Was jetzt zu tun ist“ (done screen) and the text for the message — Tobias 2026-12-26; what they
// say comes from logic/flowGuide.ts.
import { useId, useState } from 'react';
import { APP_CONFIG } from '../config';
import {
  firstRoleOf,
  flowGuide,
  messageFor,
  type GuideStep,
  type WhatNow,
} from '../logic/flowGuide';
import { masterDataFragment, masterDataLinkBase } from '../logic/masterDataLink';
import { currentPart } from '../logic/questionnaire';
import { allPartsDone, type Session } from '../logic/session';
import { copyFeedback, keyedLines, type CopyState } from './fieldKinds';
import { MasterDataLink } from './MasterDataLink';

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

/**
 * Where somebody else than the one who prepares the questionnaire begins (`startsWith`): the link for
 * that person, before anything is filled in. It opens an empty questionnaire and holds nothing.
 */
export function FirstRoleLink({ session }: { session: Session }) {
  const { questionnaire, form } = session;
  const { definition } = form;
  const first = firstRoleOf(definition);
  const begun = definition.roles.some((role) => currentPart(questionnaire, role.id));
  if (begun || !first || definition.startsWith === undefined) return null;
  const base = masterDataLinkBase(location.href, APP_CONFIG.appAddress).split('?')[0] ?? '';
  const link = masterDataFragment({}, definition.id);
  if (!base.startsWith('https:') || !link.ok) return null;
  return (
    <details className="pass-on-message">
      <summary>Link für: {first.label} (am eigenen Gerät ausfüllen)</summary>
      <p className="muted">
        Der Link beginnt einen leeren Fragebogen und enthält keine Angaben, auch keine von Ihnen.
        Die Person füllt ihren Teil aus und schickt Ihnen danach die PDF; Sie öffnen sie hier und
        ergänzen Ihren Teil.
      </p>
      <MasterDataLink
        url={`${base}${link.fragment}`}
        label={`Link für: ${first.label}`}
        shareTitle={definition.title}
      />
    </details>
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
