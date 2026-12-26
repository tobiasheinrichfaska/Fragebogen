// The draft Zustimmung 1.3.0 (audit 2026-12-26): only what is taken over from another file differs from
// 1.2.0. With last year's file the Kanzlei got the date of the old letter and the old returns as given
// answers and was ready at once — the consent named the version sent a year ago (§ 87d Abs. 3 AO).
import { fieldsById } from '../../src/logic/form';
import { currentPart } from '../../src/logic/questionnaire';
import { enterRole, startSession, summaryOf, takeOver } from '../../src/logic/session';
import { completeForm } from '../support/completeForm';
import { formVersion } from '../support/formFiles';

const form = formVersion('steuerfreigabe', '1.3.0');
const before = formVersion('steuerfreigabe', '1.2.0');

it('differs from 1.2.0 only by what a file hands on', () => {
  const kept: string[] = [];
  const plain = (d: typeof form.definition) => ({
    ...d,
    version: '',
    revised: '',
    sections: d.sections.map((section) => ({
      ...section,
      fields: section.fields.map(({ carryOver, ...field }) => {
        if (d === form.definition && carryOver !== false) kept.push(field.id);
        return field;
      }),
    })),
  });
  expect(plain(form.definition)).toEqual(plain(before.definition));
  expect(kept).toEqual(['mandantName', 'zustimmungMandant', 'unterzeichnerName', 'ehegatteName']);
});

it.each([before, form])('takes over the names of last year’s file only (from %#)', (source) => {
  const taken = takeOver(startSession(form, '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f'), {
    questionnaire: completeForm(source, 'last'),
    form: source,
    altered: false,
  });
  if (!taken.ok) throw new Error(taken.message);
  const q = taken.session.questionnaire;
  const answered = (role: string) =>
    Object.entries(currentPart(q, role)?.data ?? {})
      .filter(([, value]) => value !== null)
      .map(([id]) => id);
  expect(answered('kanzlei')).toEqual(['mandantName']);
  expect(answered('mandant').sort()).toEqual(['unterzeichnerName', 'zustimmungMandant']);
  expect(taken.lines.join(' ')).not.toContain('nicht übernommen:');
  const kanzlei = enterRole(taken.session, 'kanzlei');
  if (!kanzlei.ok) throw new Error(kanzlei.message);
  const missing = summaryOf(kanzlei.session)?.missingRequired;
  expect(missing).toEqual(expect.arrayContaining(['vorlageDatum', 'erklaerungen']));
  const fields = fieldsById(form.definition);
  for (const id of missing ?? []) expect(fields.get(id)?.role).toBe('kanzlei');
});
