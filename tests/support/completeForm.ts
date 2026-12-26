// A form filled in completely with invented answers, every needed role sealed — the questionnaires
// the link test page carries (src/build/linkTest.ts): how long is a link to a whole questionnaire?
import { fieldsById } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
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
  type Session,
} from '../../src/logic/session';
import { note, QUESTIONNAIRE_ID, STROKES } from './sample';
import { candidates, type Strategy } from './sampleAnswers';

const AT = { local: '2026-12-26T10:00:00.000+01:00', utc: '2026-12-26T09:00:00.000Z' };

function filled(base: Session, roleId: string, strategy: Strategy): Session {
  const entered = enterRole(base, roleId);
  if (!entered.ok) throw new Error(`${roleId}: ${entered.message} ${entered.detail.join(', ')}`);
  let s = entered.session;
  const fields = fieldsById(s.form.definition);
  for (let i = 0; i < 600; i++) {
    const step = currentStep(s);
    if (!step || step.kind === 'summary') break;
    if (step.kind === 'notice') s = acknowledge(s, step.infoBlockId, true);
    else {
      const field = fields.get(step.fieldId);
      if (!field) throw new Error(`no field ${step.fieldId}`);
      if (step.state !== 'answered') {
        const data = currentPart(s.questionnaire, roleId)?.data ?? {};
        const taken = candidates(s.form.definition, field, strategy, data)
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

/** Every needed role filled in and sealed, the signatures drawn (`strokes`); throws when one cannot be. */
export function completeForm(
  form: RegisteredForm,
  strategy: Strategy,
  strokes = STROKES,
): Questionnaire {
  let s = startSession(form, QUESTIONNAIRE_ID);
  for (const [i, role] of form.definition.roles.entries()) {
    if (roleStates(s).find((r) => r.role.id === role.id)?.notNeeded !== false) continue;
    const sealed = seal(filled(s, role.id, strategy), {
      nonce: (i + 1).toString(16).padStart(2, '0').repeat(16),
      systemNote: note(AT.local, AT.utc),
      ...(role.signature === 'none' ? {} : { signature: { method: 'drawn', strokes } }),
      now: AT,
    });
    if (!sealed.ok) throw new Error(`${role.id}: ${sealed.message} ${sealed.detail.join(' ')}`);
    s = leaveRole(sealed.session);
  }
  if (!allPartsDone(s)) throw new Error('not every needed part is done');
  return s.questionnaire;
}
