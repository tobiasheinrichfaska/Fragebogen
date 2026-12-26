// Personalfragebogen 1.6.0 and Sofortmeldung 1.4.0 (Tobias 2026-12-26) against the versions before them:
// what the Kanzlei has of every firm is no longer asked where the employee sees it, the Sofortmeldung
// begins with the person, and the employer hands out the notice about identity papers on a sheet.
import { firstRoleOf, flowGuide, organiserOf } from '../../src/logic/flowGuide';
import { fieldsById, noticeHash } from '../../src/logic/form';
import type { FieldDefinition, FormDefinition } from '../../src/logic/model';
import {
  allPartsDone,
  enterRole,
  fillMasterData,
  startSession,
  type Session,
} from '../../src/logic/session';
import { RETIRED_MASTER_DATA } from '../../src/logic/masterData';
import { currentPart } from '../../src/logic/questionnaire';
import { completeRole } from '../support/completeForm';
import { formVersion } from '../support/formFiles';
import { QUESTIONNAIRE_ID } from '../support/sample';

const versionOf = (id: string, version: string) => formVersion(id, version).definition;
/** A field without what only says how it is presented or whether a template may hold it. */
const content = (field: FieldDefinition | undefined) =>
  Object.entries(field ?? {}).filter(([key]) => key !== 'personal' && key !== 'handout');
const compared = (before: FormDefinition, now: FormDefinition) => {
  const old = fieldsById(before);
  const own = fieldsById(now);
  return {
    gone: [...old.keys()].filter((id) => !own.has(id)).sort(),
    added: [...own.keys()].filter((id) => !old.has(id)).sort(),
    changed: [...own.keys()].filter(
      (id) =>
        old.has(id) &&
        JSON.stringify(content(old.get(id))) !== JSON.stringify(content(own.get(id))),
    ),
  };
};

describe('Personalfragebogen 1.6.0', () => {
  const before = versionOf('personalfragebogen', '1.5.0');
  const now = versionOf('personalfragebogen', '1.6.0');

  it('drops only what the lohnabrechnende Stelle has of every firm', () => {
    expect(compared(before, now)).toEqual({
      gone: [
        'agBetriebsnummer',
        'agGefahrtarif',
        'agNummernVorhanden',
        'agSozialkasseAndere',
        'agSozialkassen',
        'agSteuernummer',
        'agTarif',
      ],
      added: [],
      // Its purpose no longer speaks of the Betriebsnummer.
      changed: ['agBetriebsstaette'],
    });
    expect(now.limits?.join(' ')).toContain('liegen der lohnabrechnenden Stelle schon vor');
  });

  it('keeps every rule, proposal and hint, without the two on the numbers', () => {
    expect(now.derivations).toEqual(before.derivations);
    expect(now.exclusions).toEqual(before.exclusions);
    const gone = ['betriebsnummerFehlt', 'steuernummerFehlt'];
    expect(now.checkHints).toEqual(before.checkHints?.filter((hint) => !gone.includes(hint.id)));
    expect(now.infoBlocks).toEqual(before.infoBlocks);
    expect(now.roles).toEqual(before.roles);
  });

  // An older link still holds them: no message, and the rest is filled as before.
  it('passes over the dropped entries of an older link', () => {
    const entered = enterRole(
      startSession(formVersion('personalfragebogen', '1.6.0'), QUESTIONNAIRE_ID),
      'arbeitgeber',
    );
    if (!entered.ok) throw new Error(entered.message);
    const filled = fillMasterData(entered.session, {
      firma: 'Beispiel Bau GmbH',
      betriebsnummer: '12345671',
      ...Object.fromEntries(Object.keys(RETIRED_MASTER_DATA).map((key) => [key, 'x'])),
    });
    expect(filled.ok && filled.skipped).toEqual([]);
    const part = filled.ok && currentPart(filled.session.questionnaire, 'arbeitgeber');
    expect(part ? part.data.agFirma : undefined).toBe('Beispiel Bau GmbH');
  });
});

describe('Sofortmeldung 1.4.0', () => {
  const before = versionOf('sofortmeldung', '1.3.0');
  const now = versionOf('sofortmeldung', '1.4.0');
  const start = () => startSession(formVersion('sofortmeldung', '1.4.0'), QUESTIONNAIRE_ID);

  it('asks the employer one question more, about the sheet, and nothing else changed', () => {
    expect(compared(before, now)).toEqual({ gone: [], added: ['agAusweisHinweis'], changed: [] });
    const own = [...fieldsById(now).values()].filter((field) => field.role === 'arbeitgeber');
    // The firm first, like the official form.
    expect([own[0]?.id, own.at(-1)?.id]).toEqual(['agFirma', 'agAusweisHinweis']);
  });

  // § 2a Abs. 2 SchwarzArbG: before the work begins, „nachweislich und schriftlich“.
  it('lets the person read the notice and the employer hand out its sheet', () => {
    const notice = now.infoBlocks.find((block) => block.id === 'mitfuehrungspflicht');
    expect(notice).toMatchObject({ role: 'person', acknowledgement: 'read' });
    expect(notice?.sheet).toContain('§ 2a Abs. 1 Schwarzarbeitsbekämpfungsgesetz');
    const field = fieldsById(now).get('agAusweisHinweis');
    expect(field?.handout).toBe('mitfuehrungspflicht');
    expect(field?.help).toContain('vor dem Arbeitsbeginn nachweislich und schriftlich');
  });

  const guide = (s: Session) => flowGuide(s, allPartsDone(s), true);

  it('recommends that the person begins, whose file then holds nothing of the employer', () => {
    expect([firstRoleOf(now)?.id, organiserOf(now)?.id]).toEqual(['person', 'arbeitgeber']);
    expect(firstRoleOf(before)?.id).toBe('arbeitgeber');
    const shown = guide(start());
    expect(shown.steps[0]?.who).toBe('Beschäftigte Person');
    expect(shown.notes.join(' ')).toContain(
      'So stehen in der Datei, die „Beschäftigte Person“ behält, keine Angaben von „Arbeitgeber“.',
    );
    const signed = completeRole(start(), 'person', 'first');
    expect(Object.keys(signed.questionnaire.parts)).toEqual(['person']);
  });

  it.each([
    ['person', 'arbeitgeber'],
    ['arbeitgeber', 'person'],
  ])('is complete when %s begins and %s follows', (first, then) => {
    const s = completeRole(completeRole(start(), first, 'first'), then, 'first');
    expect(allPartsDone(s)).toBe(true);
  });
});

// Tobias 2026-12-26: „hier wird kein PDF gebraucht, sondern der Mitarbeiter bestätigt den Hinweis im
// elektronischen Fragebogen“.
describe('Sofortmeldung 1.5.0', () => {
  const before = versionOf('sofortmeldung', '1.4.0');
  const now = versionOf('sofortmeldung', '1.5.0');
  const start = () => startSession(formVersion('sofortmeldung', '1.5.0'), QUESTIONNAIRE_ID);
  const NOTICE = 'mitfuehrungspflicht';

  it('asks the employer nothing about a sheet any more, and nothing else changed', () => {
    expect(compared(before, now)).toEqual({ gone: ['agAusweisHinweis'], added: [], changed: [] });
    expect(now.sections.flatMap((s) => s.fields).filter((f) => f.handout !== undefined)).toEqual(
      [],
    );
    expect(now.infoBlocks.filter((block) => block.sheet !== undefined)).toEqual([]);
    expect(before.checkHints?.map((hint) => hint.id)).toEqual([
      ...(now.checkHints ?? []).map((hint) => hint.id),
      'ausweisHinweisOffen',
    ]);
    // No text sends anybody to a paper of this notice.
    expect(JSON.stringify(now)).not.toMatch(/auf Papier|Blatt/);
  });

  it('has the person confirm the notice, sealed with the signature', () => {
    const notice = now.infoBlocks.find((block) => block.id === NOTICE);
    expect(notice).toMatchObject({ role: 'person', acknowledgement: 'read' });
    expect(notice?.text).toContain('Das geschieht mit diesem Hinweis');
    if (!notice) throw new Error('no notice');
    const signed = completeRole(start(), 'person', 'first');
    const part = currentPart(signed.questionnaire, 'person');
    expect(part?.seal?.payload.acknowledgements).toContainEqual(
      expect.objectContaining({ infoBlockId: NOTICE, kind: 'read', textHash: noticeHash(notice) }),
    );
  });

  it('is complete once the employer has given his part, too', () => {
    const s = completeRole(completeRole(start(), 'person', 'first'), 'arbeitgeber', 'first');
    expect(allPartsDone(s)).toBe(true);
  });
});
