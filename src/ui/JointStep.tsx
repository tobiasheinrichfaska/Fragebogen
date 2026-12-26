// Interview step for a joint page (`FormDefinition.jointPages`, Tobias 2026-12-26): several preselected
// yes/no and choice questions on one screen with one "Weiter", e.g. what the employer's business is.
import { fieldsById } from '../logic/form';
import type { InterviewStep } from '../logic/interview';
import type { JointPage } from '../logic/model';
import { currentPart, presetOf } from '../logic/questionnaire';
import {
  answer,
  deferPage,
  filledFromLink,
  nextStep,
  passingWarnings,
  skipToMissing,
  type Session,
} from '../logic/session';
import { Card, Explainer } from './common';
import { FieldInput } from './FieldInput';
import { Nav } from './Nav';

interface Props {
  session: Session;
  page: JointPage;
  steps: readonly InterviewStep[];
  onSession: (session: Session) => void;
  onWarnings: (session: Session, warnings: readonly string[]) => void;
}

export function JointStep({ session, page, steps, onSession, onWarnings }: Props) {
  const fields = fieldsById(session.form.definition);
  const part =
    session.role === undefined ? undefined : currentPart(session.questionnaire, session.role);
  const asked = page.fields.flatMap((id) => {
    const field = fields.get(id);
    const step = steps.find((one) => one.kind === 'question' && one.fieldId === id);
    return field && step?.kind === 'question' ? [{ field, step }] : [];
  });
  const valueOf = (id: string) => part?.data[id] ?? null;
  const locked = asked.some(
    ({ field, step }) => step.required && valueOf(field.id) === null && step.state !== 'deferred',
  );
  const open = asked.some(
    ({ field, step }) =>
      (valueOf(field.id) === null && step.state !== 'deferred') ||
      presetOf(part, field.id) !== undefined,
  );
  const leave = (move: (current: Session) => Session) => {
    const warnings = page.fields.flatMap((id) => passingWarnings(session, id));
    if (warnings.length > 0) onWarnings(session, [...new Set(warnings)]);
    onSession(move(session));
  };
  const skip = () => {
    const result = deferPage(session, page);
    if (!result.ok) return;
    onWarnings(result.session, result.warnings);
    onSession(nextStep(result.session));
  };
  return (
    <Card>
      <div className="question joint">
        <h2 tabIndex={-1}>{page.title}</h2>
        {page.help !== undefined && <p className="help">{page.help}</p>}
        {asked.map(({ field, step }) => {
          const id = `field-${field.id}`;
          return (
            <div key={field.id} className="joint-question">
              <p id={`${id}-label`} className="master-question">
                {field.question ?? field.label}
              </p>
              {field.help !== undefined && <p className="help">{field.help}</p>}
              <Explainer path={field.explainer} />
              <FieldInput
                field={field}
                id={id}
                value={part?.data[field.id]}
                text=""
                onText={() => undefined}
                onChoose={(raw) => {
                  const result = answer(session, field.id, raw);
                  if (!result.ok) return;
                  onWarnings(result.session, result.warnings);
                  onSession(result.session);
                }}
                onSubmit={() => undefined}
                selectOnArrow
              />
              {filledFromLink(session, field.id) && (
                <p className="muted">Vorbelegt aus Ihrem Stammdaten-Link.</p>
              )}
              {step.state === 'deferred' && valueOf(field.id) === null && (
                <p className="muted">Übersprungen – Sie können die Frage jetzt beantworten.</p>
              )}
            </div>
          );
        })}
      </div>
      <Nav
        session={session}
        steps={steps}
        onSession={onSession}
        onNext={() => leave(nextStep)}
        onSkip={() => leave(skipToMissing)}
        {...(open ? { onDefer: skip } : {})}
        deferSlot
        nextDisabled={locked}
      />
    </Card>
  );
}
