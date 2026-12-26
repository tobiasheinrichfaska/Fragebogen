// The case format and its runner themselves: what a careless case could hide must fail — a misspelt
// key, question, option or column, an answer nobody is asked for, an expectation that says nothing.
import { readFileSync } from 'node:fs';
import mappingsRaw from '../fixtures/export/beispiel.json';
import { parseExportMappings } from '../../src/logic/exportMapping';
import { decodeCases, type Fall } from '../support/caseFormat';
import { CASE_DAY, runCase } from '../support/caseRun';
import { formVersion } from '../support/formFiles';

const versions = ['1.3.0', '1.4.0'].map((version) => formVersion('personalfragebogen', version));

type Json = Record<string, unknown>;
const file = (): { vorlagen: Json; faelle: [Json] } & Json => ({
  titel: 'Beispiel',
  herkunft: { befund: '2026-12-25' },
  fassungen: { ab: '1.4.0' },
  vorlagen: {
    Arbeitnehmerin: {
      rolle: 'person',
      antworten: {
        geburtsdatum: '1990-05-17',
        status: 'arbeitnehmer',
        grundsicherung: false,
        bezugRente: false,
        artLautVereinbarung: 'festeStelle',
        weitereBeschaeftigung: false,
        krankenversicherung: 'gesetzlich',
      },
    },
  },
  faelle: [
    {
      id: 'X-01',
      titel: 'feste Stelle',
      sachverhalt: 'Arbeitnehmerin mit 1.900 €.',
      antworten: {
        person: { wie: 'Arbeitnehmerin' },
        arbeitgeber: {
          antworten: {
            agBeschaeftigungsbeginn: '2026-03-01',
            agEntgeltArt: 'monatsentgelt',
            agMonatsentgelt: '1900.00',
            agBeschaeftigungsart: 'svpflichtig',
            agBefristet: false,
          },
        },
      },
      erwartet: { vorschlaege: { personengruppe: { wert: '101', pruefen: false } } },
    },
  ],
});

/** The file with one place changed; the path as in the messages, a value of undefined removes it. */
function changed(path: string, value: unknown) {
  const raw = file();
  const keys = path.split('.');
  const last = keys.pop() ?? '';
  let at: Json = path.startsWith('$.') ? raw : raw.faelle[0];
  for (const key of keys) if (key !== '$') at = (at[key] ??= {}) as Json;
  if (value === undefined) Reflect.deleteProperty(at, last);
  else at[last] = value;
  return raw;
}
function run(raw: unknown, mappings?: Parameters<typeof runCase>[2]): string[] {
  const { faelle, issues } = decodeCases(raw);
  expect(issues).toEqual([]);
  return faelle.flatMap((fall: Fall) => runCase(fall, versions, mappings));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${CASE_DAY}T12:00:00`) });
});
afterEach(() => {
  vi.useRealTimers();
});

it('takes the example as it stands', () => {
  expect(run(file())).toEqual([]);
});

it('the example of the README works as it stands', () => {
  const text = readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  const [, example = ''] = /```json\n([\s\S]*?)```/.exec(text) ?? [];
  const { faelle, issues } = decodeCases(JSON.parse(example));
  expect(issues).toEqual([]);
  expect(faelle).toHaveLength(2);
  for (const fall of faelle) expect(runCase(fall, versions)).toEqual([]);
});

describe('a file is refused', () => {
  it.each<[string, string, unknown, string]>([
    ['an unknown key', 'erwarted', {}, 'X-01.erwarted: unknown property'],
    ['no expectation', 'erwartet', undefined, 'X-01.erwartet: missing'],
    ['an empty expectation', 'erwartet', {}, 'expects nothing'],
    ['an empty proposal', 'erwartet.vorschlaege.personengruppe', {}, 'expects nothing'],
    [
      'a value that says nothing',
      'erwartet.vorschlaege.personengruppe.wert',
      '???',
      'leaves everything open',
    ],
    ['an empty list', 'erwartet.keineHinweise', [], 'needs at least 1'],
    ['no facts', 'sachverhalt', '', 'must not be empty'],
    ['an odd id', 'id', 'eins', 'must match'],
    ['no origin', '$.herkunft', undefined, 'X-01.herkunft: missing'],
    ['an example without its place', 'herkunft', { beispiel: 'GfR 2026' }, 'and its place'],
    ['no versions', '$.fassungen', undefined, 'X-01.fassungen: missing'],
    ['versions the wrong way round', 'fassungen', { ab: '1.4.0', bis: '1.3.0' }, 'ends before'],
    ['a base that does not exist', 'antworten.person.wie', 'Azubi', 'no earlier base "Azubi"'],
    ['a base of another role', 'antworten.arbeitgeber.wie', 'Arbeitnehmerin', 'a base of person'],
    ['leaving out what is not there', 'antworten.person.ohne', ['iban'], 'no answer "iban"'],
    [
      'repeating the base',
      'antworten.person.antworten',
      { status: 'arbeitnehmer' },
      'already says so',
    ],
    ['an unused base', '$.vorlagen.Azubi', { rolle: 'person' }, 'no case starts from it'],
    ['a role order without a role', 'reihenfolge', ['person'], 'names other roles'],
    [
      'a name of the payroll program',
      'erwartet.lohnuebergabe',
      { angaben: {}, schreibt: [{ wert: '1', feld: 'Feld' }] },
      'only in *.local.json',
    ],
  ])('%s', (_name, path, value, message) => {
    expect(decodeCases(changed(path, value)).issues.join('\n')).toContain(message);
  });
});

describe('a case fails', () => {
  const ag = 'antworten.arbeitgeber.antworten';
  it.each<[string, string, unknown, string]>([
    ['another value', 'erwartet.vorschlaege.personengruppe.wert', '102', 'is 101, wanted 102'],
    ['a missing check', 'erwartet.vorschlaege.personengruppe.pruefen', true, 'asks for no check'],
    [
      'a value where there is none',
      'erwartet.vorschlaege.personengruppe',
      { stand: 'keiner' },
      '101',
    ],
    [
      'a value where the app should say „?“',
      'erwartet.vorschlaege.personengruppe',
      { stand: 'offen' },
      '101, wanted offen',
    ],
    ['an unknown proposal', 'erwartet.vorschlaege.pgr', { wert: '101' }, 'no proposal "pgr"'],
    ['words not named', 'erwartet.begruendung', { nennt: ['Azubi'] }, 'does not name „Azubi“'],
    ['words named', 'erwartet.begruendung', { nenntNicht: ['Merkmale'] }, 'names „Merkmale“'],
    ['the mark of a rare case', 'erwartet.selten', true, 'not marked as rare'],
    ['a missing hint', 'erwartet.hinweise', { bicPasstNicht: true }, 'is missing'],
    ['a misspelt hint', 'erwartet.keineHinweise', ['bicPasst'], 'unknown hint "bicPasst"'],
    ['more hints', 'erwartet.keineHinweise', ['*'], 'appears'],
    ['a missing exclusion', 'erwartet.ausschluesse', { unstaendig: true }, 'is missing'],
    ['a misspelt question', `${ag}.agBefristed`, false, 'unknown question'],
    ['a question nobody asks', `${ag}.agBefristetBis`, '2026-12-31', 'does not ask'],
    ['an unknown option', `${ag}.agBeschaeftigungsart`, 'svpflicht', 'refuses'],
    ['another spelling', `${ag}.agMonatsentgelt`, '1.900,00', 'is stored as "1900.00"'],
    ['an empty answer', `${ag}.agKldb`, null, 'leave it out'],
    [
      'an unknown column',
      `${ag}.agSachbezuege`,
      [{ rowId: 'r1', sbArt: 'dienstwagen', art: 'x' }],
      'refuses "agSachbezuege"',
    ],
    ['a question that is asked', 'erwartet.nichtGefragt', ['status'], '"status" is asked'],
    ['a question that is not asked', 'erwartet.gefragt', ['agBefristetBis'], 'is not asked'],
    ['nothing missing', 'erwartet.fehlend', ['status'], '"status" is not missing'],
    ['a missing answer', 'erwartet.nichtFehlend', ['familienname'], 'is missing'],
    ['no refusal', 'erwartet.abgelehnt', { agBefristet: 'x' }, 'does not refuse'],
    ['no contradiction', 'erwartet.widersprueche', ['Name'], 'no contradiction names'],
    ['a version nobody has', 'fassungen', { ab: '9.0.0' }, 'no version from 9.0.0'],
    [
      'an old version that is right',
      'frueher',
      [
        {
          fassungen: { ab: '1.3.0', bis: '1.3.0' },
          fehler: 'x',
          erwartet: { vorschlaege: { personengruppe: { wert: '102' } } },
        },
      ],
      '1.3.0: personengruppe is 101',
    ],
  ])('%s', (_name, path, value, message) => {
    expect(run(changed(path, value)).join('\n')).toContain(message);
  });

  it('not for an answer only another version of its range knows, but for one it does not ask', () => {
    const raw = changed('antworten.arbeitgeber.antworten.agNummernVorhanden', 'beide');
    raw.faelle[0].fassungen = { ab: '1.3.0' };
    // New in 1.4.0; 1.3.0 leaves it out.
    expect(run(raw)).toEqual([]);
    // 1.3.0 has this question, but only for people who are retired.
    (raw.faelle[0].antworten as { person: Json }).person.antworten = { bezugPension: true };
    raw.faelle[0].erwartet = { gefragt: ['status'] };
    expect(run(raw)).toEqual(['1.3.0: the form does not ask "bezugPension"']);
  });
});

describe('the parts of an expectation', () => {
  it('a refused answer with words of the message', () => {
    const raw = changed('antworten.arbeitgeber.antworten.agMonatsentgelt', 'viel');
    (raw.faelle[0].erwartet as Json) = { abgelehnt: { agMonatsentgelt: 'Betrag' } };
    expect(run(raw)).toEqual([]);
  });

  it('contradictions, exactly, and what a completed part hands to the next role', () => {
    const raw = file();
    const [fall] = raw.faelle;
    fall.antworten = {
      arbeitgeber: { antworten: { agFamilienname: 'Muster', agVorname: 'Erika' } },
      person: { antworten: { vorname: 'Erna' } },
    };
    fall.reihenfolge = ['arbeitgeber', 'person'];
    raw.vorlagen = {};
    // The family name is proposed from the employer's part, the first name was changed.
    fall.erwartet = { widersprueche: ['Vorname'], nichtFehlend: ['familienname'] };
    expect(run(raw)).toEqual([]);
    fall.erwartet = { widersprueche: [] };
    expect(run(raw).join()).toContain('contradiction:');
  });

  it('the payroll hand-over, with an invented mapping', () => {
    const parsed = parseExportMappings(mappingsRaw);
    const mappings = parsed.ok ? parsed.mappings : [];
    const raw = file();
    const wanted = { angaben: { mode: 'neu' }, schreibt: [{ wert: '1900,00' }] };
    raw.faelle[0].erwartet = { lohnuebergabe: wanted };
    expect(run(raw, mappings)).toEqual([]);
    // Without a mapping the part is not checked; the collection reports the case as skipped.
    expect(run(raw)).toEqual([]);
    raw.faelle[0].erwartet = {
      lohnuebergabe: {
        ...wanted,
        schreibt: [{ wert: '1,00' }],
        schreibtNicht: ['1900,00', '2,00'],
        nennt: ['Zuschlag'],
      },
    };
    expect(run(raw, mappings)).toEqual([
      '1.4.0: the hand-over does not write „1,00“',
      '1.4.0: the hand-over writes „1900,00“',
      expect.stringContaining('does not name „Zuschlag“'),
    ]);
  });

  // Audit 2026-12-26: a value the sheet marks „nicht übertragen“ counted as written here.
  it('a value the hand-over leaves out and shows on the sheet all the same', () => {
    const parsed = parseExportMappings(mappingsRaw);
    // The wage type of this record is left to the Kanzlei, so its amount stays out of the file.
    const mappings = (parsed.ok ? parsed.mappings : []).map((mapping) => ({
      ...mapping,
      records: mapping.records.filter(({ mask }) => mask === 'Beispiel|Bezug'),
    }));
    const raw = file();
    const wanted = { angaben: { mode: 'neu' }, schreibtNicht: ['1900,00'] };
    raw.faelle[0].erwartet = { lohnuebergabe: { ...wanted, nennt: ['nicht übertragen'] } };
    expect(run(raw, mappings)).toEqual([]);
    raw.faelle[0].erwartet = {
      lohnuebergabe: { angaben: wanted.angaben, schreibt: [{ wert: '1900,00' }] },
    };
    expect(run(raw, mappings)).toEqual(['1.4.0: the hand-over does not write „1900,00“']);
  });
});
