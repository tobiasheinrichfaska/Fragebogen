// Personalfragebogen 1.0.0, employer's part: the pay is asked before the kind of employment, and the tax
// number is required for a Minijob only (Tobias 2026-10-30). The scenarios of the social-insurance
// assessment are cases: tests/faelle/personalfragebogen/ (personengruppe-, hinweise- and
// fragen-grundfaelle, kurzfristig-laufende-und-jahreswechsel, sonderfaelle-ausgeschlossen).
import { formVersion } from '../support/formFiles';

const fields = formVersion('personalfragebogen', '1.0.0').definition.sections.flatMap(
  (section) => section.fields,
);

it('requires the employer’s tax number for a Minijob only (DEÜV Tz. 1.3.7)', () => {
  const field = fields.find((f) => f.id === 'agSteuernummer');
  expect(field?.required).toBe(false);
  expect(field?.requiredIf).toEqual({ field: 'agBeschaeftigungsart', equals: 'minijob' });
});

it('asks the employer for the pay before the kind of employment', () => {
  const order = fields.map((f) => f.id);
  for (const id of ['agEntgeltArt', 'agMonatsentgelt', 'agErwartetMonat', 'agEinmalzahlungen']) {
    expect(order).toContain(id);
    expect(order.indexOf(id)).toBeLessThan(order.indexOf('agBeschaeftigungsart'));
  }
  expect(order.indexOf('agSonderstatus')).toBeLessThan(order.indexOf('agEntgeltArt'));
});
