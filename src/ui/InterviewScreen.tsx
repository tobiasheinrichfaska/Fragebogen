// The interview of the role at the device: one step per screen (notice, question, summary).
// All rules live in the logic layer (session.ts, interview.ts); this only renders and dispatches.
import { useEffect, useRef, useState } from 'react';
import { todayIso } from '../logic/clock';
import { describeDateOrderProblem } from '../logic/dateOrder';
import { fillPlaceholders } from '../logic/display';
import {
  fieldLabelIn,
  fieldStates,
  fieldsById,
  fieldsOfRole,
  roleLabel,
  roleOf,
  proposedAsToday,
} from '../logic/form';
import { fillingHints } from '../logic/hints';
import { initialInput, interviewProgress, progressLine, screenKey } from '../logic/interview';
import { availableOptions } from '../logic/optionConditions';
import type { InterviewStep } from '../logic/interview';
import { masterDataKeyFor, masterDataOf, mergedMasterData } from '../logic/masterData';
import { MASTER_DATA_LINK_MESSAGES, masterDataFragment } from '../logic/masterDataLink';
import { ISSUE_MESSAGES } from '../logic/issues';
import type { FieldDefinition, FieldId, FormDefinition } from '../logic/model';
import { currentPart, latestSealed, presetOf } from '../logic/questionnaire';
import {
  acknowledge,
  answer,
  currentStep,
  deferEmptied,
  editFromSummary,
  filledFromLink,
  preselected,
  fixedFields,
  goTo,
  leaveEmpty,
  neverShown,
  nextStep,
  noticeFromSummary,
  outOfScopeOf,
  passingWarnings,
  previousStep,
  proposedBy,
  quickAnswer,
  skipToMissing,
  stepBack,
  stepsFor,
  summaryOf,
  type Session,
  type SessionResult,
} from '../logic/session';
import { outsideValidityAdviceFor } from '../logic/validity';
import { Banner, Card, Explainer, NoticeText, PassedOver, type BannerMessage } from './common';
import { JointStep } from './JointStep';
import { MasterDataLink } from './MasterDataLink';
import { Nav } from './Nav';
import { isTextLike, takesStepFocus, typedSince } from './fieldKinds';
import { AnswerText } from './PayrollView';
import { PayrollStep } from './PayrollStep';
import { focusHeading, focusIsLost, showAboveButtons, useCardFocus } from './focus';
import { FieldInput } from './FieldInput';
import { SaveLinkButton } from './SaveLinkDialog';
import { TableStep } from './TableStep';
import { TemplateOffer } from './TemplateOffer';
import { createNoticePdf } from './pdfActions';
import { contentMoved } from './strayClicks';
import { usePendingCommit, usePendingRef, useTyped, type PendingRef } from './pendingCommit';

interface Props {
  session: Session;
  /** The form versions this app carries: a reference date outside the validity names the one that fits. */
  forms: readonly FormDefinition[];
  onSession: (session: Session) => void;
  onBanner: (message: BannerMessage | undefined) => void;
  /** Whether the step holds typed input that is not taken over yet (stable: a state setter). */
  onTyped: (typed: boolean) => void;
  onSign: () => void;
  /** Gets the session with the step's input taken over. */
  onPause: (session: Session) => void;
  onSaveInterim: () => void;
  /** „Als Link speichern“ with the session that holds the step's input; undefined where no link can be. */
  onSaveLink: ((session: Session) => void) | undefined;
  onDiscard: () => void;
  /** „Vorlage erstellen“, where the form allows it. */
  onTemplate?: () => void;
}

/** What to do about the role's reference date outside the validity, with the app's versions. */
function validityAdvice(session: Session, forms: readonly FormDefinition[]): string | undefined {
  const role = session.role;
  if (role === undefined) return undefined;
  const data = currentPart(session.questionnaire, role)?.data ?? {};
  return outsideValidityAdviceFor(forms, session.form.definition, role, data);
}

/** The warnings of an answer as one banner; the validity warning says what to do about it. */
function warningBanner(
  session: Session,
  forms: readonly FormDefinition[],
  warnings: readonly string[],
): BannerMessage | undefined {
  if (warnings.length === 0) return undefined;
  const advice = validityAdvice(session, forms);
  const texts = warnings.map((warning) =>
    warning === ISSUE_MESSAGES['validity.outside'] && advice !== undefined
      ? `${warning} ${advice}`
      : warning,
  );
  return { tone: 'warning', text: texts.join(' ') };
}

/** How the summary names a value nobody has changed yet: whose preselection it is. */
function presetLabel(
  session: Session,
  fieldId: FieldId,
  fields: ReturnType<typeof fieldsById>,
): string | undefined {
  const proposer = proposedBy(session, fieldId, fields);
  if (proposer !== undefined) return `vorbelegt von: ${proposer}`;
  if (filledFromLink(session, fieldId)) return 'vorbelegt aus Ihrem Stammdaten-Link';
  return preselected(session, fieldId) ? 'vorbelegt' : undefined;
}

export function InterviewScreen(props: Props) {
  const { session, onPause } = props;
  const pending = usePendingRef();
  const steps = stepsFor(session);
  const step = currentStep(session, steps);
  const screen = useRef<HTMLDivElement>(null);
  const shownStep = useRef<string | undefined>(undefined);
  const mounted = useRef(false);
  // A new step begins at its heading (audit 2026-12-23, finding 5): the button pressed is gone with
  // the old step, and a screen reader then names the new question. The first step of the screen
  // only takes a lost focus (cycle 3, finding 3); never away from a focus outside the interview.
  const shown = step && screenKey(step);
  useEffect(() => {
    const first = !mounted.current;
    mounted.current = true;
    if (!first && shownStep.current === shown) return;
    shownStep.current = shown;
    const inside = screen.current?.contains(document.activeElement) === true;
    if (takesStepFocus(first, focusIsLost(), inside)) focusHeading(screen.current);
  }, [shown]);
  const progress = interviewProgress(steps);
  const role =
    session.role === undefined ? undefined : roleOf(session.form.definition, session.role);
  if (!step || !role) return null;
  const tableField =
    step.kind === 'question' ? fieldsById(session.form.definition).get(step.fieldId) : undefined;
  const jointPage =
    step.kind === 'question'
      ? session.form.definition.jointPages?.find((page) => page.id === step.joint)
      : undefined;
  const complete = step.kind === 'summary' && summaryOf(session)?.readyToSign === true;
  // The links below leave the step, or save it as it is: what it has typed is taken over first (B1).
  const leaveStep = (go: (current: Session) => void) => {
    const current = pending.current ? pending.current() : session;
    if (current) go(current);
  };
  const max = Math.max(progress.total, 1);
  const isTable = tableField?.type === 'repeatGroup' || tableField?.type === 'payrollTable';
  const tableProps = (
    field: FieldDefinition,
    question: Extract<InterviewStep, { kind: 'question' }>,
  ) => ({
    session,
    field,
    step: question,
    steps,
    onSession: props.onSession,
    onWarnings: (answered: Session, warnings: readonly string[]) =>
      props.onBanner(warningBanner(answered, props.forms, warnings)),
    onTyped: props.onTyped,
    pending,
  });
  return (
    <div className="interview" ref={screen}>
      <div className="interview-head">
        <p className="muted">
          {role.stationHeading} · {progressLine(progress, complete)}
        </p>
        <progress max={max} value={complete ? max : progress.answered} />
      </div>
      {outOfScopeOf(session).length > 0 && (
        <Banner
          message={{
            tone: 'warning',
            text: `Für diesen Sonderfall ist der Fragebogen nicht gedacht – er weiß nicht, welche Angaben dafür nötig sind. Abschließen und Weitergeben sind gesperrt; bitte fragen Sie bei der Stelle nach, die den Fragebogen bekommt (hier: ${session.form.definition.recipient.label}).`,
            detail: outOfScopeOf(session),
          }}
        />
      )}
      {step.kind === 'notice' && <NoticeStep {...props} step={step} steps={steps} />}
      {step.kind === 'question' && tableField?.type === 'repeatGroup' && (
        <TableStep key={step.key} {...tableProps(tableField, step)} />
      )}
      {step.kind === 'question' && jointPage && (
        <JointStep
          key={shown}
          session={session}
          page={jointPage}
          steps={steps}
          onSession={props.onSession}
          onWarnings={(answered, warnings) =>
            props.onBanner(warningBanner(answered, props.forms, warnings))
          }
        />
      )}
      {step.kind === 'question' && tableField?.type === 'payrollTable' && (
        <PayrollStep key={step.key} {...tableProps(tableField, step)} />
      )}
      {step.kind === 'question' && !jointPage && !isTable && (
        <QuestionStep key={step.key} {...props} step={step} steps={steps} pending={pending} />
      )}
      {step.kind === 'summary' && <SummaryStep {...props} steps={steps} />}
      <p className="pause">
        {props.onSaveLink && (
          <SaveLinkButton
            onSave={() =>
              leaveStep((current) => {
                props.onSession(current);
                props.onSaveLink?.(current);
              })
            }
          />
        )}
        {step.kind !== 'summary' && (
          <button
            type="button"
            className="link"
            onClick={() => leaveStep((current) => props.onSession(goTo(current, 'summary')))}
          >
            Zur Zusammenfassung – alle Angaben ansehen und ändern
          </button>
        )}
        <button type="button" className="link" onClick={() => leaveStep(onPause)}>
          Unterbrechen – zur Übersicht (Angaben bleiben erhalten)
        </button>
        <button type="button" className="link danger" onClick={props.onDiscard}>
          Fragebogen verwerfen
        </button>
      </p>
    </div>
  );
}

/** The interview's steps, computed once per render of the screen (stepsFor). */
type Steps = { steps: readonly InterviewStep[] };

function NoticeStep({
  session,
  onSession,
  step,
  steps,
}: Props & Steps & { step: Extract<InterviewStep, { kind: 'notice' }> }) {
  const block = session.form.definition.infoBlocks.find((b) => b.id === step.infoBlockId);
  const role = session.role ?? '';
  if (!block) return null;
  const confirmed = (session.acknowledged[role] ?? []).includes(block.id);
  const label =
    block.acknowledgement === 'paperHandout'
      ? 'Ich habe diesen Hinweis auf Papier erhalten.'
      : 'Ich habe den Hinweis gelesen.';
  return (
    <Card title={block.title}>
      <NoticeText text={block.text} />
      <p className="muted">Stand: {block.asOf.split('-').reverse().join('.')}</p>
      <Explainer path={block.explainer} />
      <label className="confirm">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => onSession(acknowledge(session, block.id, event.target.checked))}
        />
        {label}
      </label>
      {/* Always shown, so the buttons stay where they are after the tick (Chrome evaluation
          2026-11-13, B24, B25). */}
      {block.acknowledgement === 'paperHandout' && (
        <p className="muted">
          Ihr Arbeitgeber händigt Ihnen diesen Hinweis auf Papier aus. Bestätigen Sie erst, wenn Sie
          ihn erhalten haben. Weitermachen können Sie schon vorher, abschließen erst nach der
          Bestätigung.
        </p>
      )}
      <Nav session={session} steps={steps} onSession={onSession} />
    </Card>
  );
}

function QuestionStep({
  session,
  forms,
  onSession,
  onBanner,
  onTyped,
  step,
  steps,
  pending,
}: Props & Steps & { step: Extract<InterviewStep, { kind: 'question' }>; pending: PendingRef }) {
  const field = fieldsById(session.form.definition).get(step.fieldId);
  const part =
    session.role === undefined ? undefined : currentPart(session.questionnaire, session.role);
  const value = field ? part?.data[field.id] : undefined;
  const [first] = useState(() =>
    field
      ? initialInput(session.form.definition, field, part?.data ?? {}, todayIso())
      : { text: '', suggested: false },
  );
  const [text, setText] = useState(first.text);
  // The text taken over last while the question stays open („Als Link speichern“).
  const [stored, setStored] = useState(first.text);
  // Kept while the question is open: an answer taken out does not vanish under the pointer.
  const [held] = useState(value);
  const [error, setError] = useState<{ text: string } | undefined>();
  const keepFocus = useCardFocus();
  // Before the early return, like every hook: the links of the screen take the typed text over; an
  // untouched step stays as it is, as with "Zurück": a proposal is not answered by passing it (audit
  // 2026-12-23), nor an open question as left empty, which kept another role's proposal away
  // (audit 2026-12-24).
  usePendingCommit(pending, () => {
    if (!field || !isTextLike(field)) return session;
    if (!typedSince(stored, text)) return session;
    const result = answer(session, field.id, text.trim() === '' ? null : text);
    if (!result.ok) {
      setError({ text: result.message });
      return undefined;
    }
    setError(undefined);
    setStored(text);
    onBanner(warningBanner(result.session, forms, result.warnings));
    return result.session;
  });
  useTyped(onTyped, field !== undefined && isTextLike(field) && typedSince(stored, text));
  // The message stands below the options, on a phone behind the button row: a refused answer looked
  // like a dead button. A new object each time, so the same message is shown again (audit 2026-12-25).
  // The question first: it stays in sight wherever both fit on the screen.
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error === undefined) return;
    showAboveButtons(message.current?.closest('.card')?.querySelector('h2'));
    showAboveButtons(message.current);
  }, [error]);
  if (!field) return null;
  const proposer = proposedBy(session, field.id);
  const inputId = `field-${field.id}`;
  const textLike = isTextLike(field);
  const empty = textLike ? text.trim() === '' : value === undefined || value === null;
  // Locks "Weiter" and, with it, Enter in the box: it stored the question as left empty, which kept
  // another role's proposal away (audit 2026-12-24).
  const locked = step.required && empty && step.state !== 'deferred';
  // Every question can be put back, one with a preselected answer too, which then goes
  // (Tobias 2026-12-26); an answer somebody gave is taken out first.
  const untouched =
    (presetOf(part, field.id) !== undefined || first.suggested) && !typedSince(first.text, text);
  const canPutBack = (empty || untouched) && step.state !== 'deferred';

  const commit = (raw: unknown): Session | undefined => take(answer(session, field.id, raw));

  const take = (result: SessionResult): Session | undefined => {
    if (!result.ok) {
      setError({ text: result.message });
      return undefined;
    }
    setError(undefined);
    onBanner(warningBanner(result.session, forms, result.warnings));
    return result.session;
  };

  const leave = (move: (s: Session) => Session) => {
    let current = session;
    // A skipped required question passed again untouched stays unanswered, as skipping left it: null
    // kept another role's proposal away (audit 2026-12-24).
    const passedAgain = step.required && empty && !typedSince(first.text, text);
    if (textLike && !passedAgain) {
      const committed = commit(text.trim() === '' ? null : text);
      if (!committed) return;
      current = committed;
    } else if (!textLike) {
      const warnings = passingWarnings(session, field.id);
      if (warnings.length > 0) onBanner(warningBanner(session, forms, warnings));
    }
    onSession(move(current));
  };
  const next = () => leave(nextStep);
  // "Zurück" keeps what was typed here, like the links that leave the step (audit 2026-12-23,
  // cycle 8); an untouched step goes back as it is, so a proposal is not answered by passing it.
  const back = () => {
    if (typedSince(first.text, text)) leave(previousStep);
    else onSession(previousStep(session));
  };

  // A yes/no or single choice is the whole answer: it moves on at once (back is one click away).
  // Several options and the days of a calendar stay on the step until "Weiter".
  const choose = (raw: unknown) => {
    const committed = commit(raw);
    if (!committed) return;
    const several = field.type === 'multiChoice' || field.type === 'calendar';
    onSession(several ? committed : nextStep(committed));
  };

  const chooseQuick = (raw: string | null) => {
    const committed = take(quickAnswer(session, field.id, raw));
    if (committed) onSession(nextStep(committed));
  };

  const fields = fieldsById(session.form.definition);
  const said = (text: string) =>
    fillPlaceholders(
      text,
      (id) => fields.get(id),
      (id) => part?.data[id],
    );

  // A yes/no or single choice can be taken back; a required one is then open again and can be skipped
  // (Tobias 2026-12-26: a questionnaire prepared for somebody else could not leave it open).
  const clearable =
    !textLike &&
    (field.type === 'boolean' || field.type === 'choice') &&
    value !== undefined &&
    value !== null;
  const clear = () => {
    const committed = commit(null);
    if (committed) onSession(committed);
  };

  const sheet = async (notice: string) => {
    const message = await createNoticePdf(session, notice);
    contentMoved();
    onBanner({ ...message, reveal: true });
  };

  const putBack = () => {
    const result = deferEmptied(session, field.id);
    if (!result.ok) {
      setError({ text: result.message });
      return;
    }
    // Deleting an answer ends its message, as "Weiter" does; passing an open question leaves the
    // message of an earlier answer (audit 2026-12-24).
    if (value !== undefined && value !== null) {
      onBanner(warningBanner(result.session, forms, result.warnings));
    }
    onSession(nextStep(result.session));
  };

  return (
    <Card>
      <div className={`question level-${Math.min(step.level, 3)}`}>
        <h2 id={`${inputId}-label`} tabIndex={-1}>
          {said(field.question ?? field.label)}
          {step.required ? '' : <span className="muted"> (freiwillig)</span>}
        </h2>
        <PassedOver session={session} step={step} />
        {field.help !== undefined && <p className="help">{said(field.help)}</p>}
        {filledFromLink(session, field.id) && (
          <p className="link-note">Vorbelegt aus Ihrem Stammdaten-Link – bitte prüfen.</p>
        )}
        {preselected(session, field.id) && <p className="link-note">Vorbelegt – bitte prüfen.</p>}
        {/* Stays while the step is open: when it vanished at the first key, „Weiter“ moved up
            under the finger (Chrome evaluation 2026-11-13, part 2 B13). */}
        {first.suggested && (
          <p className="link-note">
            {field.type === 'date' && !proposedAsToday(field)
              ? 'Vorschlag aus der Versicherungsnummer – bitte prüfen.'
              : 'Vorschlag aus Ihren Angaben – Sie können ihn ändern.'}
          </p>
        )}
        {proposer !== undefined && (
          <p className="link-note">Vorbelegt von {proposer} – bitte prüfen.</p>
        )}
        <Explainer path={field.explainer} />
        {field.handout !== undefined && (
          <p>
            <button type="button" onClick={() => void sheet(field.handout ?? '')}>
              Hinweisblatt als PDF erstellen
            </button>
          </p>
        )}
        <FieldInput
          field={field}
          id={inputId}
          value={value}
          text={text}
          onText={(t) => {
            setText(t);
            setError(undefined);
          }}
          onChoose={choose}
          onSubmit={locked ? () => undefined : next}
          {...(error === undefined ? {} : { errorId: `${inputId}-error` })}
          context={{ definition: session.form.definition, data: part?.data ?? {} }}
          options={availableOptions(
            session.form.definition,
            field,
            part?.data ?? {},
            (other) => latestSealed(session.questionnaire, other)?.data,
            held,
          )}
        />
        {clearable && (
          <p className="clear-choice">
            <button
              type="button"
              className="link"
              onClick={(event) => {
                keepFocus(event.currentTarget);
                clear();
              }}
            >
              Auswahl aufheben
            </button>
          </p>
        )}
        {field.quickAnswers && (
          <div className="quick-answers">
            {/* Leaving it empty is offered only while the question is not required right now. */}
            {field.quickAnswers
              .filter((quick) => quick.value !== null || !step.required)
              .map((quick) => (
                <button key={quick.label} type="button" onClick={() => chooseQuick(quick.value)}>
                  {quick.label}
                </button>
              ))}
          </div>
        )}
        {error !== undefined && (
          <p ref={message} className="field-error" role="alert" id={`${inputId}-error`}>
            {error.text}
          </p>
        )}
        {step.state === 'deferred' && empty && (
          <p className="muted">Übersprungen – Sie können die Frage jetzt beantworten.</p>
        )}
      </div>
      <Nav
        session={session}
        steps={steps}
        onSession={onSession}
        onBack={back}
        onNext={next}
        onSkip={() => leave(skipToMissing)}
        {...(canPutBack ? { onDefer: putBack } : {})}
        deferSlot={step.state !== 'deferred'}
        nextDisabled={locked}
      />
    </Card>
  );
}

function SummaryStep({
  session,
  steps,
  forms,
  onSession,
  onBanner,
  onSign,
  onSaveInterim,
  onTemplate,
}: Props & Steps) {
  const keepFocus = useCardFocus();
  const summary = summaryOf(session);
  const role = session.role;
  const definition = session.form.definition;
  const part = role === undefined ? undefined : currentPart(session.questionnaire, role);
  if (!summary || role === undefined || !part) return null;
  const fields = fieldsById(definition);
  const label = (id: string) => fieldLabelIn(fields, id);
  const fixed = fixedFields(session);
  const states = fieldStates(definition, role, part.data);
  const visible = new Set([
    ...steps.flatMap((step) => (step.kind === 'question' ? [step.fieldId] : [])),
    ...[...fixed.keys()].filter((id) => states.get(id)?.visible === true),
  ]);
  const others = definition.roles.filter(
    (other) => other.id !== role && latestSealed(session.questionnaire, other.id),
  );
  // The link for next time keeps what the loaded link held for other forms (Tobias 2026-11-03).
  const unseen = neverShown(session, role);
  const own = masterDataOf(definition, role, part.data, unseen);
  const masterData = mergedMasterData(
    session.masterData?.record,
    definition,
    role,
    part.data,
    unseen,
  );
  // Opened next time, it begins a new questionnaire of this form (Tobias 2026-11-03).
  const prepares = Object.keys(masterDataOf(definition, role, part.data)).length > 0;
  const link =
    prepares && Object.keys(masterData).length > 0
      ? masterDataFragment(masterData, definition.id)
      : undefined;
  const ownLabels = fieldsOfRole(definition, role).flatMap((field) => {
    const key = masterDataKeyFor(field, (id) => part.data[id] ?? null);
    return key !== undefined && Object.hasOwn(own, key.key) && field.type !== 'payrollTable'
      ? [key.label]
      : [];
  });
  // Of a payroll table the link holds the wage types only.
  const linksColumns = fieldsOfRole(definition, role).some(
    ({ type, masterData: key }) =>
      type === 'payrollTable' && key !== undefined && Object.hasOwn(own, key),
  );
  const fromOthers = Object.keys(masterData).filter((key) => !Object.hasOwn(own, key)).length;
  const partLabel = roleLabel(definition, role);
  // Missing required answers stand at the top with their link; "Übersprungen" keeps the rest.
  const voluntaryDeferred = summary.deferred.filter((id) => !summary.missingRequired.includes(id));
  const checks = fillingHints(session.questionnaire, definition, role);

  return (
    <Card title="Zusammenfassung">
      {(summary.missingRequired.length > 0 ||
        summary.missingNotices.length > 0 ||
        summary.dateOrder.length > 0) && (
        // Missing answers, unconfirmed notices and dates out of order, in one place at the top (test
        // report 2026-11-06: an unconfirmed notice further down was not found). A date outside the
        // validity and a special case also block signing; each has its own banner.
        <div className="skipped missing" role="group" aria-label="Fehlende Pflichtangaben">
          <p>
            <strong>Das fehlt noch, bevor Sie abschließen können:</strong>
          </p>
          <ul>
            {summary.missingRequired.map((id) => (
              <li key={id}>
                <span>{label(id)}</span>
                <button
                  type="button"
                  className="link"
                  onClick={() => onSession(editFromSummary(session, id))}
                >
                  beantworten
                </button>
              </li>
            ))}
            {summary.missingNotices.map((id) => (
              <li key={`notice-${id}`}>
                <span>
                  Bestätigung: {definition.infoBlocks.find((b) => b.id === id)?.title ?? id}
                </span>
                <button
                  type="button"
                  className="link"
                  onClick={() => onSession(noticeFromSummary(session, id))}
                >
                  ansehen und bestätigen
                </button>
              </li>
            ))}
            {summary.dateOrder.map((problem) => (
              <li key={`order-${problem.fieldId}-${problem.other}`}>
                <span>{describeDateOrderProblem(problem, label)}</span>
                <button
                  type="button"
                  className="link"
                  onClick={() => onSession(editFromSummary(session, problem.fieldId))}
                >
                  ändern
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {checks.length > 0 && (
        <div className="skipped checks" role="group" aria-label="Bitte prüfen">
          <p>
            <strong>Bitte prüfen:</strong> Das kann richtig sein; abschließen können Sie trotzdem.
          </p>
          <ul>
            {checks.map((check) => {
              // Never a field another station decided: it has no question here, and "ändern"
              // led to the first step instead (audit 2026-11-14).
              const target = check.fields.find((id) => visible.has(id) && !fixed.has(id));
              return (
                <li key={check.id}>
                  <span>
                    {check.message}
                    {check.detail.length > 0 && (
                      <span className="muted"> {check.detail.join(' ')}</span>
                    )}
                  </span>
                  {target !== undefined && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => onSession(editFromSummary(session, target))}
                    >
                      ändern
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {summary.outsideValidity && (
        <Banner
          message={{
            tone: 'warning',
            text: `Der Stichtag ${summary.outsideValidity.value} liegt außerhalb der Gültigkeit dieser Formularfassung (sie ${summary.outsideValidity.validity}). So lässt sich nicht unterschreiben. ${validityAdvice(session, forms) ?? ''}`.trim(),
          }}
        />
      )}
      {voluntaryDeferred.length > 0 && (
        <div className="skipped" role="group" aria-label="Übersprungene Fragen">
          <p>
            <strong>Übersprungen:</strong> Beantworten Sie diese freiwilligen Fragen jetzt oder
            lassen Sie sie leer.
          </p>
          <ul>
            {voluntaryDeferred.map((id) => (
              <li key={id}>
                <span>{label(id)}</span>
                <button
                  type="button"
                  className="link"
                  onClick={() => onSession(editFromSummary(session, id))}
                >
                  beantworten
                </button>
                <button
                  type="button"
                  className="link"
                  onClick={(event) => {
                    keepFocus(event.currentTarget);
                    const result = leaveEmpty(session, id);
                    if (result.ok) onSession(result.session);
                    else onBanner({ tone: 'error', text: result.message, reveal: true });
                  }}
                >
                  leer lassen
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {summary.inactive.length > 0 && (
        <Banner
          message={{
            tone: 'info',
            // Tobias 2026-11-06: "verworfene Angaben" reads clearer than "nicht unterschrieben".
            text: 'Verworfene Angaben: Ihre Voraussetzung gilt nicht mehr, deshalb fallen sie beim Unterschreiben weg. Ändern Sie die Antwort zurück, sind sie wieder da:',
            detail: summary.inactive.map((entry) => `${label(entry.fieldId)} (${entry.reason})`),
          }}
        />
      )}

      {definition.sections.map((section) => {
        const own = section.fields.filter((f) => f.role === role && visible.has(f.id));
        if (own.length === 0) return null;
        return (
          <div key={section.id} className="summary-section">
            <h3>{section.title}</h3>
            <dl>
              {own.map((field) => {
                const preset = fixed.has(field.id)
                  ? undefined
                  : presetLabel(session, field.id, fields);
                return (
                  <div key={field.id} className="summary-row">
                    <dt>{field.label}</dt>
                    <AnswerText field={field} value={part.data[field.id]} />
                    <dd>
                      {fixed.has(field.id) ? (
                        <span className="muted">festgelegt von: {fixed.get(field.id)}</span>
                      ) : (
                        <button
                          type="button"
                          className="link"
                          onClick={() => onSession(editFromSummary(session, field.id))}
                        >
                          ändern
                        </button>
                      )}
                      {preset !== undefined && <span className="muted"> ({preset})</span>}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        );
      })}

      {others.map((other) => {
        const sealed = latestSealed(session.questionnaire, other.id);
        const otherFields = fieldsOfRole(definition, other.id).filter(
          (f) => sealed && f.id in sealed.data,
        );
        if (!sealed || otherFields.length === 0) return null;
        return (
          <div key={other.id} className="summary-section other-role">
            <h3>Angaben: {other.label} (abgeschlossen, nur lesen)</h3>
            <p className="muted">
              Mit Ihrem Abschluss bestätigen Sie, diese Fassung erhalten zu haben.
            </p>
            <dl>
              {otherFields.map((field) => (
                <div key={field.id} className="summary-row">
                  <dt>{field.label}</dt>
                  <AnswerText field={field} value={sealed.data[field.id]} />
                </div>
              ))}
            </dl>
          </div>
        );
      })}

      {link && (
        <div className="summary-section">
          <h3>Stammdaten für das nächste Mal</h3>
          {link.ok ? (
            <>
              <p className="muted">
                Legen Sie diesen Link als Lesezeichen an. Er beginnt beim nächsten Mal gleich einen
                neuen Fragebogen „{definition.title}“.
                {ownLabels.length > 0 &&
                  ` Diese Angaben sind dann schon eingetragen und werden nicht mehr gefragt: ${ownLabels.join(', ')}.`}
                {linksColumns &&
                  ' Die Lohnarten der Lohntabelle stehen auch schon da; nach den Personen und Werten wird gefragt.'}
                {fromOthers === 1
                  ? ' Eine weitere Angabe aus Ihrem bisherigen Link bleibt erhalten.'
                  : fromOthers > 0
                    ? ` Weitere ${String(fromOthers)} Angaben aus Ihrem bisherigen Link bleiben erhalten.`
                    : ''}{' '}
                {`Der Link enthält nur Angaben aus dem Teil „${partLabel}“.`}
              </p>
              <MasterDataLink url={`${location.href.split('#')[0] ?? ''}${link.fragment}`} />
            </>
          ) : (
            <p className="field-error" role="alert">
              Für diese Angaben lässt sich kein Stammdaten-Link erzeugen:{' '}
              {MASTER_DATA_LINK_MESSAGES[link.issue]}
            </p>
          )}
        </div>
      )}

      {onTemplate && prepares && (
        <div className="summary-section">
          <h3>Vorlage für weitere Fragebögen</h3>
          <TemplateOffer onTemplate={onTemplate} />
        </div>
      )}

      <div className="nav">
        <button
          type="button"
          className="back"
          disabled={stepBack(session, steps) === undefined}
          onClick={() => onSession(previousStep(session))}
        >
          Zurück
        </button>
        <button type="button" onClick={onSaveInterim}>
          Zwischenstand speichern
        </button>
        <button type="button" className="primary" disabled={!summary.readyToSign} onClick={onSign}>
          Weiter zum Abschluss
        </button>
      </div>
    </Card>
  );
}
