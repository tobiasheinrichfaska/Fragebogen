// Personalfragebogen 1.8.0 (Tobias 2027-01-01: the employer decides how the wage is paid, a mere change
// asks for the Versicherungsnummer instead of the basic data, Urlaubsgeld among the allowances). Which
// answers bring which question, hint or proposal: tests/faelle/personalfragebogen/ (auszahlung-arbeitgeber,
// reine-aenderung, urlaubsgeld).
import { initialInput } from '../../src/logic/interview';
import { fieldsById } from '../../src/logic/form';
import { parseMasterDataFragment } from '../../src/logic/masterDataLink';
import { currentPart } from '../../src/logic/questionnaire';
import {
  answer,
  askedSteps,
  enterRole,
  summaryOf,
  startSession,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { formVersion } from '../support/formFiles';
import { QUESTIONNAIRE_ID } from '../support/sample';

const before = formVersion('personalfragebogen', '1.7.0').definition;
const form = formVersion('personalfragebogen', '1.8.0');
const now = form.definition;
const idsOf = (definition: typeof now, role: string) =>
  definition.sections.flatMap((s) => s.fields).flatMap((f) => (f.role === role ? [f.id] : []));
const must = (result: SessionResult): Session => {
  if (!result.ok) throw new Error(result.message);
  return result.session;
};

describe('Personalfragebogen 1.8.0', () => {
  it('keeps every question of 1.7.0 and adds five fields', () => {
    const added = [...fieldsById(now).keys()].filter((id) => !fieldsById(before).has(id));
    expect(added.sort()).toEqual(
      [
        ...['agAuszahlung', 'agVersicherungsnummer', 'anlassPerson'],
        ...['auszahlungArbeitgeber', 'geaendert'],
      ].sort(),
    );
    expect([...fieldsById(before).keys()].filter((id) => !fieldsById(now).has(id))).toEqual([]);
    expect(idsOf(now, 'person').slice(0, 5)).toEqual([
      ...['familienname', 'vorname', 'anlassPerson', 'versicherungsnummer', 'geaendert'],
    ]);
  });

  it('proposes the same keys as 1.7.0, only the digits nobody asked about stay open', () => {
    const open = new Set(['tsSchule', 'tsAusbildung']);
    for (const derivation of now.derivations ?? []) {
      const earlier = before.derivations?.find((one) => one.id === derivation.id);
      if (!open.has(derivation.id)) expect(derivation).toEqual(earlier);
      else expect({ ...derivation, rules: derivation.rules?.slice(0, -1) }).toEqual(earlier);
    }
    expect(now.exclusions).toEqual(before.exclusions);
  });

  it('proposes the birth date from the Versicherungsnummer', () => {
    const field = fieldsById(now).get('geburtsdatum');
    if (!field) throw new Error('no geburtsdatum');
    expect(initialInput(now, field, { versicherungsnummer: '65170590M520' }, '2027-01-01')).toEqual(
      { text: '17.05.1990', suggested: true },
    );
  });

  // A preselection of a question nobody is asked is no answer of the person.
  it('lists no preselection as a dropped answer in the summary of a mere change', () => {
    let s = must(enterRole(startSession(form, QUESTIONNAIRE_ID), 'person'));
    expect(currentPart(s.questionnaire, 'person')?.data).toMatchObject({ anschriftAusland: false });
    for (const [id, value] of Object.entries({
      familienname: 'Musterfrau',
      vorname: 'Erika',
      anlassPerson: 'aenderung',
      versicherungsnummer: '65 170590 M 520',
      geaendert: ['nichts'],
    }))
      s = must(answer(s, id, value));
    expect(summaryOf(s)?.inactive).toEqual([]);
    const asked = askedSteps(s).flatMap((x) => (x.kind === 'question' ? [x.fieldId] : []));
    expect(asked).toContain('geburtsdatum');
    for (const id of ['geburtsort', 'anschriftAusland', 'zahlungsweg', 'schulabschluss'])
      expect(asked).not.toContain(id);
    // Ticked later, the preselection is there again.
    s = must(answer(s, 'geaendert', ['anschrift']));
    expect(askedSteps(s)).toContainEqual(
      expect.objectContaining({ fieldId: 'anschriftAusland', state: 'answered' }),
    );
  });

  it('takes the way of payment from the bookmark link, so nobody is asked again', () => {
    const link = parseMasterDataFragment('#stammdaten=1&auszahlung=bar');
    expect(link).toMatchObject({ ok: true });
    expect(fieldsById(now).get('agAuszahlung')).toMatchObject({
      masterData: 'auszahlung',
      initial: 'person',
    });
  });
});
