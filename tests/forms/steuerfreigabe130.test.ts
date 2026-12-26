// The Zustimmung 1.3.0 (audit 2026-12-26): what is taken over from another file differs from 1.2.0, and
// the label over the list of what the client consents to (Tobias 2026-12-26: „die einzelnen
// zugestimmten Bereiche als Liste“ in the PDF). With last year's file the Kanzlei got the date of the old letter and the old returns as given
// answers and was ready at once — the consent named the version sent a year ago (§ 87d Abs. 3 AO).
import { readFileSync, writeFileSync } from 'node:fs';
import { writeQuestionnairePdf } from '../../src/io/pdfWriter';
import { fieldsById } from '../../src/logic/form';
import { isPlainObject } from '../../src/logic/jcs';
import type { Questionnaire } from '../../src/logic/model';
import { currentPart } from '../../src/logic/questionnaire';
import {
  answer,
  enterRole,
  startNewVersion,
  startSession,
  summaryOf,
  takeOver,
} from '../../src/logic/session';
import { completeForm, completeRole } from '../support/completeForm';
import { formVersion } from '../support/formFiles';
import { pieces } from '../support/pdfPieces';
import { QUESTIONNAIRE_ID } from '../support/sample';

const form = formVersion('steuerfreigabe', '1.3.0');
const before = formVersion('steuerfreigabe', '1.2.0');

it('differs from 1.2.0 only by what a file hands on and one label', () => {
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
  const list = fieldsById(form.definition).get('zustimmungErklaerungen');
  expect(list?.label).toBe('Zustimmung zu diesen Erklärungen');
  const expected = JSON.parse(
    JSON.stringify(plain(before.definition), (_, value: unknown) =>
      isPlainObject(value) && value.id === 'zustimmungErklaerungen'
        ? { ...value, label: list?.label }
        : value,
    ),
  ) as unknown;
  expect(plain(form.definition)).toEqual(expected);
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

const print = async (questionnaire: Questionnaire) => {
  const font = (name: string) =>
    new Uint8Array(readFileSync(new URL(`../../assets/fonts/${name}`, import.meta.url)));
  const fonts = {
    sans: font('NotoSans-Regular.subset.ttf'),
    bold: font('NotoSans-SemiBold.subset.ttf'),
    mono: font('NotoSansMono-Regular.subset.ttf'),
  };
  const created = { local: '2026-12-26T10:00:00.000+01:00', utc: '2026-12-26T09:00:00.000Z' };
  const written = await writeQuestionnairePdf(
    { questionnaire, form, origin: 'published', config: {}, created },
    fonts,
  );
  if (process.env.SHOW_PDF !== undefined) writeFileSync(process.env.SHOW_PDF, written.bytes);
  return (await pieces(written.bytes)).map((piece) => piece.text);
};

it('prints what the client consents to as a list, one return per line', async () => {
  const field = fieldsById(form.definition).get('zustimmungErklaerungen');
  const all = (field?.options ?? []).map((option) => option.id);
  const lines = await print(completeForm(form, 'last', undefined, { erklaerungen: all }));
  // Once in the Kanzlei's part and once under the consent, each on a line of its own.
  for (const { label } of field?.options ?? []) {
    expect(lines.filter((line) => line === `– ${label}`)).toHaveLength(2);
  }
  expect(lines).toContain('Zustimmung zu diesen Erklärungen');
}, 60_000);

// Review 2026-12-26: „– Offenlegung … [2]“ read as if only that return had been changed later.
it('marks a list changed later at its label, not behind its last line', async () => {
  const field = fieldsById(form.definition).get('erklaerungen');
  const all = (field?.options ?? []).map((option) => option.id);
  let s = startSession(form, QUESTIONNAIRE_ID);
  s = completeRole(s, 'kanzlei', 'first', undefined, { erklaerungen: all.slice(0, 2) });
  s = completeRole(s, 'mandant', 'first');
  for (const role of ['kanzlei', 'mandant']) {
    const again = startNewVersion(s, role);
    if (!again.ok) throw new Error(again.message);
    const changed = role === 'kanzlei' ? answer(again.session, 'erklaerungen', all) : again;
    if (!changed.ok) throw new Error('refused');
    s = completeRole(changed.session, role, 'first');
  }
  const lines = await print(s.questionnaire);
  const marked = lines.filter((line) => /\[\d\]$/.test(line));
  expect(marked.filter((line) => line.startsWith('–'))).toEqual([]);
  expect(marked.join('\n')).toMatch(/Zustimmung zu diesen Erklärungen +\[\d\]/);
}, 60_000);
