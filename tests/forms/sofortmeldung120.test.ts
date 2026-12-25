// Sofortmeldung draft 1.2.0 (Tobias 2026-12-25, audit of December 2026) against the published 1.1.0:
// the sector is that of the business as a whole (Gemeinsames Rundschreiben Meldeverfahren, Stand
// 17.06.2026, Tz. 1.1.8), a birth date without day or month, the help texts on names, street and place
// of birth, and the privacy notice as in the Personalfragebogen draft 1.4.0. Fictitious data.
import { fieldsById } from '../../src/logic/form';
import { activeExclusions, checkHints } from '../../src/logic/hints';
import { applyMasterData } from '../../src/logic/masterData';
import type { FormDefinition, Questionnaire } from '../../src/logic/model';
import { prefillFrom } from '../../src/logic/prefill';
import {
  createQuestionnaire,
  currentPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { transmissionBlockers } from '../../src/logic/requirements';
import { formVersion } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = formVersion('sofortmeldung', '1.2.0');
const before = formVersion('sofortmeldung', '1.1.0');
const personal = formVersion('personalfragebogen', '1.4.0');
const HINT = 'geburtsdatumUnvollstaendig';

const fieldOf = (of: typeof form, id: string) => {
  const found = fieldsById(of.definition).get(id);
  if (!found) throw new Error(id);
  return found;
};
const notice = (of: typeof form) =>
  of.definition.infoBlocks.find((block) => block.id === 'datenschutz')?.text ?? '';

function filled(role: string, values: Record<string, unknown>, of = form): Questionnaire {
  let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, of), of, role));
  for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, of, role, id, raw));
  return q;
}
const born = (geburtsdatum: string, german = false) =>
  filled('person', {
    geburtsdatum,
    deutscheStaatsangehoerigkeit: german,
    ...(german ? {} : { andereStaatsangehoerigkeit: 'afghanisch' }),
  });
const hints = (q: Questionnaire, of = form) => checkHints(q, of.definition).map((hint) => hint.id);

describe('the sector is that of the business as a whole', () => {
  it('asks for the business, not for the work of the person', () => {
    expect(fieldOf(before, 'agBranche').question).toContain('arbeitet die Person');
    const { question, help } = fieldOf(form, 'agBranche');
    expect(question).toBe('Zu welchem Wirtschaftsbereich gehört der Betrieb?');
    expect(help).not.toContain('in dem die Person arbeitet');
    expect(help).toContain('Es zählt der Betrieb als Ganzes');
    expect(help).toMatch(/Unternehmenszweck .* die meisten Beschäftigten .* entscheidet der Zweck/);
  });

  it('„keiner“ speaks of the business, and still blocks with the rule and its source', () => {
    const none = filled('arbeitgeber', { agBranche: 'keiner' });
    const [exclusion, ...more] = activeExclusions(none, form.definition);
    expect(more).toEqual([]);
    expect(exclusion?.message).toMatch(/Betrieb als Ganzes.*entscheidet der Zweck/);
    expect(form.definition.exclusions?.[0]?.source).toContain('Tz. 1.1.8');
    expect(transmissionBlockers(none, form).map((b) => b.code)).toContain('outOfScope');
    const label = (of: typeof form) =>
      fieldOf(of, 'agBranche').options?.find((option) => option.id === 'keiner')?.label;
    expect(label(before)).toBe('keiner dieser Bereiche');
    expect(label(form)).toBe('Der Betrieb gehört zu keinem dieser Bereiche');
  });

  // The answer names the same thing as before, the sector that brings the duty; the link always
  // carried it for the firm. So bookmarks made with 1.1.0 stay valid.
  it('keeps field, answers and link key', () => {
    const ids = (of: typeof form) => fieldOf(of, 'agBranche').options?.map((option) => option.id);
    expect(ids(form)).toEqual(ids(before));
    expect(fieldOf(form, 'agBranche').masterData).toBe('branche');
    const applied = applyMasterData(filled('arbeitgeber', {}), form, 'arbeitgeber', {
      branche: 'gastgewerbe',
    });
    if (!applied.ok) throw new Error('refused');
    expect(currentPart(applied.questionnaire, 'arbeitgeber')?.data.agBranche).toBe('gastgewerbe');
  });
});

describe('a birth date without day or month', () => {
  it('says what to enter, in the words of the Personalfragebogen', () => {
    expect(fieldOf(before, 'geburtsdatum').help).not.toContain('Fehlt im Ausweis');
    expect(fieldOf(form, 'geburtsdatum').help).toBe(fieldOf(personal, 'geburtsdatum').help);
  });

  it.each<[string, string, boolean, boolean]>([
    ['01.01.1990, foreign', '01.01.1990', false, true],
    ['01.05.1990, foreign', '01.05.1990', false, true],
    ['17.05.1990, foreign', '17.05.1990', false, false],
    ['01.01.1990, German', '01.01.1990', true, false],
  ])('is named to the payroll office: %s', (_case, date, german, named) => {
    expect(hints(born(date, german)).includes(HINT)).toBe(named);
  });

  it('names the notation 00 and the uncertain age', () => {
    const hint = checkHints(born('01.01.1990'), form.definition).find(({ id }) => id === HINT);
    expect(hint?.message).toMatch(/00 statt 01.*Alter ist dann unsicher/);
  });

  it('goes over into the Personalfragebogen with date, nationality and hint', () => {
    const { questionnaire } = prefillFrom(
      createQuestionnaire('8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a', personal),
      personal,
      born('01.01.1990'),
      form,
    );
    expect(currentPart(questionnaire, 'person')?.data).toMatchObject({
      geburtsdatum: '1990-01-01',
      deutscheStaatsangehoerigkeit: false,
      andereStaatsangehoerigkeit: 'afghanisch',
    });
    expect(hints(questionnaire, personal)).toContain(HINT);
  });
});

describe('names, street and place of birth', () => {
  // The Vorsatzwort has a field of its own only for the family name of the person; a lone „+“ stands
  // for a missing name (DSME). Without the help two right answers contradicted each other, and
  // whoever has no such name had no way on.
  it.each([
    ['agFamilienname', 'ohne Vorsatzwort wie „von“'],
    ['vorname', 'nur das Zeichen „+“'],
    ['agVorname', 'nur das Zeichen „+“'],
    ['geburtsname', 'Vollständig mit Vorsatzwort'],
    ['strassenname', 'keinen Straßennamen'],
    ['geburtsort', 'schreiben Sie „unbekannt“'],
  ])('%s says what to enter, in the words of the Personalfragebogen', (id, words) => {
    expect(fieldOf(before, id).help ?? '').not.toContain(words);
    expect(fieldOf(form, id).help).toContain(words);
    expect(fieldOf(form, id).help).toBe(fieldOf(personal, id).help);
  });
});

describe('the privacy notice', () => {
  it('names the right to data portability in the words of the Personalfragebogen', () => {
    const rights = /Sie haben das Recht auf Auskunft[^\n]*/;
    expect(notice(before)).not.toContain('Art. 20 DSGVO');
    expect(notice(form)).toContain('(Art. 20 DSGVO)');
    expect(rights.exec(notice(form))?.[0]).toBe(rights.exec(notice(personal))?.[0]);
  });

  it('promises the deletion only for the next opening after 7 days', () => {
    expect(notice(before)).toContain('höchstens 7 Tage');
    expect(notice(form)).toContain('sonst wird er nach 7 Tagen beim nächsten Öffnen gelöscht.');
  });
});

it('differs from 1.1.0 only in the sector, the help texts, the hint and the privacy notice', () => {
  const plain = ({ sections }: FormDefinition) =>
    new Map(sections.flatMap((s) => s.fields).map((f) => [f.id, f]));
  const old = plain(before.definition);
  const now = plain(form.definition);
  expect([...now.keys()]).toEqual([...old.keys()]);
  const changed = [...now].filter(([id, f]) => JSON.stringify(f) !== JSON.stringify(old.get(id)));
  expect(changed.map(([id]) => id)).toEqual([
    'vorname',
    'geburtsname',
    'geburtsdatum',
    'geburtsort',
    'strassenname',
    'agBranche',
    'agFamilienname',
    'agVorname',
  ]);
  const texts = { question: '', help: '', purpose: '', options: [] };
  for (const [id, field] of changed) {
    expect({ ...field, ...texts }, id).toEqual({ ...old.get(id), ...texts });
  }
  const rest = (d: FormDefinition) => ({
    ...d,
    version: '',
    revised: '',
    sections: d.sections.map((section) => ({ ...section, fields: [] })),
    infoBlocks: d.infoBlocks.filter((block) => block.id !== 'datenschutz'),
    checkHints: (d.checkHints ?? []).filter((hint) => hint.id !== HINT),
    exclusions: (d.exclusions ?? []).map((e) => ({ ...e, message: '', source: '' })),
  });
  expect(rest(form.definition)).toEqual(rest(before.definition));
});
