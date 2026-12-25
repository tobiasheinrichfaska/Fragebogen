// The JAEG hints of the Personalfragebogen 1.1.0: their texts (audit 2026-11-16). When they come and
// what they name is in the cases tests/faelle/personalfragebogen/jaeg-hinweis-minijob.json and
// zweiter-minijob-privat-versichert.json.
import { formVersion } from '../support/formFiles';

it('the texts say that a further Minijob gives freedom only from the next year', () => {
  const hints = formVersion('personalfragebogen', '1.1.0').definition.checkHints ?? [];
  expect(hints.find((h) => h.id === 'jaeg')?.message).toContain(
    'bleibt die Person bis zum Ende des Kalenderjahres versicherungspflichtig',
  );
  expect(hints.find((h) => h.id === 'jaegNichtAngegeben')?.message).toContain(
    'erst ab dem nächsten Kalenderjahr',
  );
});
