// Personalfragebogen 1.4.0: what the help says about a raise above the JAEG (audit 2026-12-25). The
// proposals and hints on changed jobs, other Minijobs, pensions and the bAV are cases of the collection:
// tests/faelle/personalfragebogen/ (fortgesetzte-beschaeftigung, minijobs-vom-selben-tag,
// altersrente-und-pension, mehrere-bav-vertraege, minijob-befreiung-einheitlich,
// jahresarbeitsentgeltgrenze). Not legal advice.
import { fieldsById } from '../../src/logic/form';
import { form } from '../support/svRegeln';

it('says that a raise above the JAEG ends the insurance only with the year (§ 6 Abs. 4 SGB V)', () => {
  const fields = fieldsById(form.definition);
  for (const id of ['agUeberJaeg', 'agFirmenzahler']) {
    expect(fields.get(id)?.help, id).toMatch(/Erhöhung|Gehaltserhöhung/);
    expect(fields.get(id)?.help, id).toContain('bis zum Jahresende');
  }
});
