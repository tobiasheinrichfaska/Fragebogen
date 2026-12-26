// A form filled in completely with invented answers, every needed role sealed — the questionnaires
// the link test page carries (src/build/linkTest.ts): how long is a link to a whole questionnaire?
import { fieldsById } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { fieldsOnPage } from '../../src/logic/interview';
import type { Questionnaire } from '../../src/logic/model';
import { currentPart } from '../../src/logic/questionnaire';
import {
  acknowledge,
  allPartsDone,
  answer,
  currentStep,
  defer,
  enterRole,
  leaveRole,
  nextStep,
  roleStates,
  seal,
  startSession,
  stepsFor,
  type Session,
} from '../../src/logic/session';
import { note, QUESTIONNAIRE_ID, STROKES } from './sample';
import { candidates, type Strategy } from './sampleAnswers';

const AT = { local: '2026-12-26T10:00:00.000+01:00', utc: '2026-12-26T09:00:00.000Z' };

/** Answers by field id that go before the invented ones, in place of a preselection or earlier answer too. */
type Given = Readonly<Record<string, unknown>>;

function filled(base: Session, roleId: string, strategy: Strategy, given: Given): Session {
  const entered = enterRole(base, roleId);
  if (!entered.ok) throw new Error(`${roleId}: ${entered.message} ${entered.detail.join(', ')}`);
  let s = entered.session;
  const fields = fieldsById(s.form.definition);
  for (let i = 0; i < 600; i++) {
    const step = currentStep(s);
    if (!step || step.kind === 'summary') break;
    if (step.kind === 'notice') s = acknowledge(s, step.infoBlockId, true);
    else {
      for (const id of fieldsOnPage(s.form.definition, step.fieldId)) {
        const field = fields.get(id);
        if (!field) throw new Error(`no field ${id}`);
        const own = stepsFor(s).find((one) => one.kind === 'question' && one.fieldId === id);
        const answered = own?.kind === 'question' && own.state === 'answered';
        if (answered && !(id in given)) continue;
        const data = currentPart(s.questionnaire, roleId)?.data ?? {};
        const invented = candidates(s.form.definition, field, strategy, data);
        const taken = [...(field.id in given ? [given[field.id]] : []), ...invented]
          .map((raw) => answer(s, field.id, raw))
          .find((result) => result.ok);
        if (taken?.ok) s = taken.session;
        else {
          const deferred = defer(s, field.id);
          if (deferred.ok) s = deferred.session;
        }
      }
    }
    const moved = nextStep(s);
    if (moved.stepKey === s.stepKey) break;
    s = moved;
  }
  return s;
}

/** One role filled in and sealed on this device, its signature drawn; throws when it cannot be. */
export function completeRole(
  base: Session,
  roleId: string,
  strategy: Strategy,
  strokes = STROKES,
  given: Given = {},
): Session {
  const roles = base.form.definition.roles;
  const role = roles.find((one) => one.id === roleId);
  const sealed = seal(filled(base, roleId, strategy, given), {
    nonce: (roles.findIndex((one) => one.id === roleId) + 1)
      .toString(16)
      .padStart(2, '0')
      .repeat(16),
    systemNote: note(AT.local, AT.utc),
    ...(role?.signature === 'none' ? {} : { signature: { method: 'drawn', strokes } }),
    now: AT,
  });
  if (!sealed.ok) throw new Error(`${roleId}: ${sealed.message} ${sealed.detail.join(' ')}`);
  return leaveRole(sealed.session);
}

/** Every needed role filled in and sealed, the signatures drawn (`strokes`); throws when one cannot be. */
export function completeForm(
  form: RegisteredForm,
  strategy: Strategy,
  strokes = STROKES,
  given: Given = {},
): Questionnaire {
  let s = startSession(form, QUESTIONNAIRE_ID);
  for (const role of form.definition.roles) {
    if (roleStates(s).find((r) => r.role.id === role.id)?.notNeeded !== false) continue;
    s = completeRole(s, role.id, strategy, strokes, given);
  }
  if (!allPartsDone(s)) throw new Error('not every needed part is done');
  return s.questionnaire;
}
