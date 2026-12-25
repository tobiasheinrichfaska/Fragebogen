// Personalfragebogen 1.4.0: what the form's texts say about the plan of an applicant for a place at
// university, minors, the contents of the monthly pay, farms and the Versorgungswerk (audit
// 2026-12-25). The proposals, hints and questions are cases of the collection:
// tests/faelle/personalfragebogen/ (berufsmaessigkeit-ohne-hauptberuf, vermoegenswirksame-leistungen,
// zulagen-und-sachbezuege-im-minijob, stundenanspruch-studentenjobs). Not legal advice.
import { fieldsById } from '../../src/logic/form';
import { form } from '../support/svRegeln';

const { definition } = form;
const fields = fieldsById(definition);
const message = (id: string) => definition.checkHints?.find((h) => h.id === id)?.message ?? '';

it('asks an applicant for the plan, not only for one „nach der Schule“', () => {
  expect(fields.has('studienbeginnGeplant')).toBe(false);
  expect(fields.get('planNachSchule')?.question).not.toContain('nach der Schule');
});

it('says who signs the application of a minor for the RV exemption (GfR 2026 Anlage 2 and 3)', () => {
  const rule = 'Bei Minderjährigen unterschreibt die gesetzliche Vertretung den Antrag.';
  for (const id of ['rvBefreiungWunsch', 'agRvBefreiungEingang']) {
    expect(fields.get(id)?.help, id).toContain(rule);
  }
  expect(definition.legalNotes?.join(' ')).toContain(rule);
});

it('says what the monthly pay contains', () => {
  for (const id of ['agMonatsentgelt', 'agErwartetMonat']) {
    expect(fields.get(id)?.help, id).toMatch(/Zulagen.*Sachbezüge/);
  }
  // The hint weitereBezuegeImMinijob relies on it.
  expect(fields.get('agErwartetMonat')?.help).toContain('Sachbezüge rechnen Sie mit');
});

it('says which businesses count as a landwirtschaftlicher Betrieb (GfR B 2.3.4)', () => {
  const help = fields.get('agLandwirtschaft')?.help ?? '';
  for (const word of ['Tierhaltung', 'Forst', 'Betriebsnummer', 'die meisten']) {
    expect(help).toContain(word);
  }
});

it.each(['versorgungswerkOhneBefreiung', 'versorgungswerkBeantragt'])(
  'the hint %s says where nothing is to be done',
  (id) => {
    expect(message(id)).toMatch(/kurzfristigen Beschäftigung.*Altersvollrente/);
    expect(message(id)).toContain('nur, wenn die Beschäftigung rentenversicherungspflichtig ist');
  },
);
