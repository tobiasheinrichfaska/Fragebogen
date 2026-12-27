// Monatsmeldung 1.1.0 (quality audit 2026-12-27) against 1.0.0: only texts differ. The table shows who
// is new or leaves and which pay changed; 1.0.0 said that only the free text does. The privacy notice
// names controller, ground and storage of the contact data.
import { formVersion } from '../support/formFiles';

const old = formVersion('lohnmeldung', '1.0.0').definition;
const now = formVersion('lohnmeldung', '1.1.0').definition;
const notice = (definition: typeof now, id: string) =>
  definition.infoBlocks.find((block) => block.id === id)?.text ?? '';

it('changes three texts and nothing else', () => {
  const TEXTS = ['version', 'revised', 'infoBlocks', 'limits', 'legalNotes'];
  const rest = (definition: typeof now) =>
    Object.entries(definition).filter(([key]) => !TEXTS.includes(key));
  expect(rest(now)).toEqual(rest(old));
  for (const id of ['abgabe', 'arbeitszeit']) expect(notice(now, id)).toBe(notice(old, id));
  expect(now.limits?.filter((limit) => !old.limits?.includes(limit))).toHaveLength(1);
  expect(now.legalNotes.filter((text) => !old.legalNotes.includes(text))).toHaveLength(1);
});

it('says what the table shows and whose the contact data are', () => {
  expect(now.limits?.join(' ')).toContain(
    'geänderte Gehälter und Stundensätze zeigt die Lohntabelle',
  );
  const text = notice(now, 'datenschutz');
  expect(text).toContain('sind Sie selbst der Arbeitgeber, ist es die lohnabrechnende Stelle');
  expect(text).toContain('Art. 6 Abs. 1 Buchst. f DSGVO');
  expect(text).toContain('aufbewahrt, solange gesetzliche Fristen es verlangen');
});
