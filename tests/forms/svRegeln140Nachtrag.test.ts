// Personalfragebogen draft 1.4.0: what the form itself says after the findings of 2026-12-25 — a rule
// text, the kinds of Pension offered, a limit. The cases with their proposals and hints lie in
// tests/faelle/personalfragebogen/. Fictitious persons. Not legal advice.
import type { FieldValue } from '../../src/logic/model';
import { availableOptions } from '../../src/logic/optionConditions';
import { form } from '../support/svRegeln';

it('Vorruhestandsgeld in the RV: the time right before decides (§ 3 S. 1 Nr. 4 SGB VI)', () => {
  const rule = form.definition.derivations
    ?.find((d) => d.id === 'bgrRv')
    ?.rules?.find((r) => r.reason.includes('§ 3 S. 1 Nr. 4 SGB VI'));
  expect(rule?.reason).toContain('unmittelbar vor');
});

it('offers a Pension after the Altersgrenze only as a Versorgung wegen Alters', () => {
  const field = form.definition.sections
    .flatMap((section) => section.fields)
    .find((f) => f.id === 'pensionArt');
  if (field === undefined) throw new Error('pensionArt');
  const offered = (data: Record<string, FieldValue>) =>
    availableOptions(form.definition, field, { bezugPension: true, ...data }, () => undefined).map(
      (option) => option.id,
    );
  expect(offered({ geburtsdatum: '1957-05-17' })).toEqual(['alter']);
  expect(offered({ geburtsdatum: '1960-01-17', ragErreicht: 'ja' })).toEqual(['alter']);
  expect(offered({ geburtsdatum: '1990-05-17' })).toEqual(['alter', 'dienstunfaehigkeit']);
  expect(field.options?.find((o) => o.id === 'alter')?.label).toMatch(/Dienstunfähigkeit/);
});

it('names the Einstiegsqualifizierung among the limits', () => {
  expect(form.definition.limits?.join(' ')).toContain('Einstiegsqualifizierung');
});
