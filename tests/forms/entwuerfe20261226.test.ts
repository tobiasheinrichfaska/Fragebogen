// The drafts Personalfragebogen 1.5.0, Sofortmeldung 1.3.0 and SEPA-Mandat 1.4.0 (audit 2026-12-26) against
// the versions before them: what changed and nothing else, texts, and the Betriebsnummer from one form to the
// next. The answers and their hints are cases in tests/faelle/.
import { fieldsById } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import type { FormDefinition, Questionnaire } from '../../src/logic/model';
import { prefillFrom } from '../../src/logic/prefill';
import {
  createQuestionnaire,
  currentPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { formVersion } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const definitionOf = (id: string, version: string) => formVersion(id, version).definition;
const pairs = {
  personalfragebogen: ['1.4.0', '1.5.0'],
  sofortmeldung: ['1.2.0', '1.3.0'],
  'sepa-mandat': ['1.3.0', '1.4.0'],
} as const;

/** Ids of the entries that are new or differ. */
const changed = <T extends { id: string }>(before: readonly T[], now: readonly T[]) => {
  const old = new Map(before.map((one) => [one.id, JSON.stringify(one)]));
  expect([...old.keys()].filter((id) => !now.some((one) => one.id === id))).toEqual([]);
  return now.filter((one) => old.get(one.id) !== JSON.stringify(one)).map((one) => one.id);
};

it.each<[keyof typeof pairs, string[], string[]]>([
  [
    'personalfragebogen',
    ['agBavVertraege'],
    [
      'weitereBezuegeImMinijob',
      'weitereBezuegeImMinijobStudentenjob',
      'weitereBezuegeInAusbildung',
      'renteVorBeginnBeendet',
      'stundenJeArbeitstagUeber24',
      'vwlAnteilUeberSparrate',
      'bavZuschussUeberBeitrag',
    ],
  ],
  ['sofortmeldung', ['agBetriebsnummerVorhanden', 'agBetriebsnummer'], ['betriebsnummerFehlt']],
  ['sepa-mandat', ['bic'], ['ibanAusserhalbSepa']],
])('%s: only these questions and hints differ from the version before', (id, fields, hints) => {
  const [before, now] = pairs[id].map((version) => definitionOf(id, version)) as [
    FormDefinition,
    FormDefinition,
  ];
  const all = (d: FormDefinition) => [...fieldsById(d).values()];
  expect(changed(all(before), all(now)).sort()).toEqual([...fields].sort());
  expect(changed(before.checkHints ?? [], now.checkHints ?? []).sort()).toEqual([...hints].sort());
  const rest = (d: FormDefinition) => ({
    ...d,
    version: '',
    revised: '',
    checkHints: [],
    sections: d.sections.map((section) => ({ ...section, fields: [] })),
  });
  expect(rest(now)).toEqual(rest(before));
});

it('the SEPA-Mandat no longer suggests that an account outside SEPA works', () => {
  const help = (version: string) =>
    fieldsById(definitionOf('sepa-mandat', version)).get('bic')?.help ?? '';
  expect(help('1.3.0')).not.toContain('nur von einem Konto im SEPA-Raum');
  expect(help('1.4.0')).toContain('Abgebucht werden kann nur von einem Konto im SEPA-Raum.');
});

it('names Abs. 2 for the full reduced-earning-capacity pension of the statutory insurance', () => {
  const source = (version: string) =>
    definitionOf('personalfragebogen', version).checkHints?.find(
      (hint) => hint.id === 'renteVorBeginnBeendet',
    )?.source;
  expect(source('1.5.0')).toBe(source('1.4.0')?.replace('§ 28 Abs. 1 Nr. 2', '§ 28 Abs. 2'));
});

describe('the Betriebsnummer of the Sofortmeldung', () => {
  const sofort = formVersion('sofortmeldung', '1.3.0');
  const before = formVersion('sofortmeldung', '1.2.0');
  const personal = formVersion('personalfragebogen', '1.5.0');
  const ROLE = 'arbeitgeber';
  const data = (q: Questionnaire) => currentPart(q, ROLE)?.data;
  const start = (form: RegisteredForm) =>
    ok(startPart(createQuestionnaire('8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a', form), form, ROLE));
  const taken = (into: RegisteredForm, from: Questionnaire, form: RegisteredForm) =>
    data(prefillFrom(createQuestionnaire(QUESTIONNAIRE_ID, into), into, from, form).questionnaire);

  it('comes over from a file of the version before', () => {
    const q = ok(setValue(start(before), before, ROLE, 'agBetriebsnummer', '12345671'));
    expect(taken(sofort, q, before)).toMatchObject({
      agBetriebsnummerVorhanden: true,
      agBetriebsnummer: '12345671',
    });
  });

  // An id of its own: „Nein“ says nothing about the Steuernummer, which the other question asks for too.
  it('is still asked in the Personalfragebogen when it was missing here', () => {
    const named = ok(setValue(start(sofort), sofort, ROLE, 'agFirma', 'Muster GmbH'));
    const q = ok(setValue(named, sofort, ROLE, 'agBetriebsnummerVorhanden', false));
    const there = taken(personal, q, sofort);
    expect(there?.agFirma).toBe('Muster GmbH');
    expect(there?.agBetriebsnummer ?? null).toBeNull();
    expect(there?.agNummernVorhanden).toBe(data(start(personal))?.agNummernVorhanden);
  });
});
