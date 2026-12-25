// How long is the „Zwischenstand als Link“ of a realistically filled open draft (2026-12-02)?
// The link holds 2,000 characters at most (TRANSFER_LINK_MAX_LENGTH). Each role of the published
// Personalfragebogen 1.2.0 and Sofortmeldung 1.1.0 is walked with „Weiter“ and invented answers
// (tests/support/sampleAnswers.ts), the roles before it sealed, and the role itself left as an
// open draft; the draft goes through `transferOffer`. Pinned is which
// drafts fit a link and which are pointed to „Zwischenstand speichern“; the measured lengths are
// only printed.
import { join } from 'node:path';
import { fieldsById } from '../../src/logic/form';
import { currentPart } from '../../src/logic/questionnaire';
import {
  acknowledge,
  answer,
  currentStep,
  defer,
  enterRole,
  nextStep,
  roleStates,
  seal,
  startSession,
  type Session,
} from '../../src/logic/session';
import {
  TRANSFER_LINK_MAX_LENGTH,
  transferFragment,
  transferOffer,
} from '../../src/logic/transferLink';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { note, QUESTIONNAIRE_ID } from '../support/sample';
import { candidates } from '../support/sampleAnswers';

const AT = { local: '2026-11-13T10:00:00.000+01:00', utc: '2026-11-13T09:00:00.000Z' };
const HOSTED = 'https://fragebogen.example.org/';

const must = (result: ReturnType<typeof enterRole>): Session => {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
};

/** Enter the role and answer every question "Weiter" shows, leaving the part an open draft. */
function fillDraft(base: Session, roleId: string): Session {
  let s = must(enterRole(base, roleId));
  const fields = fieldsById(s.form.definition);
  for (let i = 0; i < 600; i++) {
    const step = currentStep(s);
    if (!step || step.kind === 'summary') break;
    if (step.kind === 'notice') {
      s = acknowledge(s, step.infoBlockId, true);
    } else {
      const field = fields.get(step.fieldId);
      if (!field) throw new Error(`no field ${step.fieldId}`);
      if (step.state !== 'answered') {
        const data = s.role === undefined ? {} : (currentPart(s.questionnaire, s.role)?.data ?? {});
        const taken = candidates(s.form.definition, field, 'first', data)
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

function sealRole(s: Session, roleId: string, nonce: string): Session {
  const role = s.form.definition.roles.find((r) => r.id === roleId);
  const sealed = seal(s, {
    nonce,
    systemNote: note(AT.local, AT.utc),
    ...(role?.signature === 'none'
      ? {}
      : { signature: { method: 'typed' as const, name: 'Erika Musterfrau' } }),
    now: AT,
  });
  if (!sealed.ok) throw new Error(`${roleId}: ${sealed.message} ${sealed.detail.join(' ')}`);
  return sealed.session;
}

/** Per role: the draft's link length (when too long, the length it would have) after the earlier roles were sealed. */
function measure(id: string, version: string) {
  const form = registeredFrom(readJson(join(FORMS_DIR, id, `${version}.json`)));
  let s = startSession(form, QUESTIONNAIRE_ID);
  const rows: { role: string; length: number | null; kind: string; interim: boolean }[] = [];
  for (const [i, role] of form.definition.roles.entries()) {
    const state = roleStates(s).find((r) => r.role.id === role.id);
    if (!state || state.notNeeded) continue;
    const draft = fillDraft(s, role.id);
    const offer = transferOffer(draft.questionnaire, form, HOSTED);
    const made = transferFragment(draft.questionnaire);
    rows.push({
      role: role.id,
      length: made.ok ? made.fragment.length : made.length,
      kind: offer.kind,
      interim: offer.kind === 'link' || offer.kind === 'tooLong' ? offer.interim : false,
    });
    s = sealRole(draft, role.id, (i + 1).toString(16).padStart(2, '0').repeat(16));
  }
  return rows;
}

describe('the length of a Zwischenstand als Link', () => {
  const byRole = (rows: ReturnType<typeof measure>) =>
    Object.fromEntries(rows.map((r) => [r.role, r]));

  it('Sofortmeldung 1.1.0: both open drafts fit the link, the employer part is the longer', () => {
    const rows = byRole(measure('sofortmeldung', '1.1.0'));
    console.info('Sofortmeldung 1.1.0', JSON.stringify(rows));
    for (const role of ['person', 'arbeitgeber']) {
      expect(rows[role]?.kind, role).toBe('link');
      expect(rows[role]?.interim, role).toBe(true);
      expect(rows[role]?.length ?? Infinity, role).toBeLessThanOrEqual(TRANSFER_LINK_MAX_LENGTH);
    }
    expect(rows['arbeitgeber']?.length ?? 0).toBeGreaterThan(rows['person']?.length ?? Infinity);
  });

  it('Personalfragebogen 1.2.0: the person part fits, the employer part is too long for a link', () => {
    const rows = byRole(measure('personalfragebogen', '1.2.0'));
    console.info('Personalfragebogen 1.2.0', JSON.stringify(rows));
    expect(rows['person']?.kind).toBe('link');
    expect(rows['person']?.interim).toBe(true);
    expect(rows['person']?.length ?? Infinity).toBeLessThanOrEqual(TRANSFER_LINK_MAX_LENGTH);
    // Pointed to „Zwischenstand speichern“ (TRANSFER_LINK_INTERIM_TOO_LONG) instead of a link.
    expect(rows['arbeitgeber']).toMatchObject({ kind: 'tooLong', interim: true });
    expect(rows['arbeitgeber']?.length ?? 0).toBeGreaterThan(TRANSFER_LINK_MAX_LENGTH);
  });
});
