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
    [
      'agBavVertraege',
      'agRvBefreiungEingang',
      'pkvBestand2002',
      'rvBefreiungWunsch',
      'vorbeschaeftigungen',
    ],
    [
      'weitereBezuegeImMinijob',
      'weitereBezuegeImMinijobStudentenjob',
      'weitereBezuegeInAusbildung',
      'renteVorBeginnBeendet',
      'stundenJeArbeitstagUeber24',
      'vwlAnteilUeberSparrate',
      'bavZuschussUeberBeitrag',
      'befreiungGiltWeiter',
      'befreiungGiltWeiterBefristet',
      'befreiungsantragFehlt',
      'befreiungsantragFehltBefristet',
      'schonBefreitOhneMinijob',
      'einmalzahlungAusserhalb',
      'einmalzahlungAusserhalbBerufsmaessig',
      'mindestlohnUnterschritten',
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
    // Of the proposals only reasons may differ, of the common cases only what the next test names.
    derivations: d.derivations?.map((derivation) => ({
      ...derivation,
      rules: derivation.rules?.map((rule) => ({ ...rule, reason: '' })),
    })),
    commonCases: undefined,
  });
  expect(rest(now)).toEqual(rest(before));
});

it('changes the reasons of the proposals and the common cases only where the audit found them wrong', () => {
  const [before, now] = pairs.personalfragebogen.map((version) =>
    definitionOf('personalfragebogen', version),
  ) as [FormDefinition, FormDefinition];
  const reasons = (d: FormDefinition) =>
    (d.derivations ?? []).flatMap(({ id, rules = [] }) =>
      rules.map(({ reason }, i) => ({ id: `${id} ${i}`, reason })),
    );
  const old = new Map(reasons(before).map(({ id, reason }) => [id, reason]));
  const texts = reasons(now).filter(({ id, reason }) => old.get(id) !== reason);
  // An exemption that goes on when a Minijob only changes, and the source for adding up a further Minijob.
  const rv = texts.filter(({ id }) => id.startsWith('bgrRv '));
  expect(rv).toHaveLength(6);
  expect(rv.every(({ reason }) => reason.includes('gilt die Befreiung weiter'))).toBe(true);
  const kv = texts.filter(({ id }) => id.startsWith('bgrKv '));
  expect(kv).toHaveLength(2);
  expect(
    kv.map(({ id, reason }) => reason.replace('B 2.2.2.2', 'B 2.2.2.8') === old.get(id)),
  ).toEqual([true, true]);
  expect(texts).toHaveLength(8);
  expect(changed(before.commonCases?.cases ?? [], now.commonCases?.cases ?? [])).toEqual([
    'festeStelleVollzeitNachArbeitslosengeld',
  ]);
  expect(now.commonCases?.except).toEqual(before.commonCases?.except);
});

it('the SEPA-Mandat no longer suggests that an account outside SEPA works', () => {
  const help = (version: string) =>
    fieldsById(definitionOf('sepa-mandat', version)).get('bic')?.help ?? '';
  expect(help('1.3.0')).not.toContain('nur von einem Konto im SEPA-Raum');
  expect(help('1.4.0')).toContain('Abgebucht werden kann nur von einem Konto im SEPA-Raum.');
});

// „Arbeitgeber“ is required in every row, also in one for a time without a job.
it('says what to enter as the employer of a time without a job', () => {
  const help = fieldsById(definitionOf('personalfragebogen', '1.5.0')).get(
    'vorbeschaeftigungen',
  )?.help;
  expect(help).toContain(
    'hatten keine Beschäftigung, tragen Sie auch diese Zeit ein, als Arbeitgeber dann die Agentur für Arbeit oder das Jobcenter.',
  );
});

it('says which answer to choose when a Minijob with an exemption only changes', () => {
  const help = (id: string) =>
    fieldsById(definitionOf('personalfragebogen', '1.5.0')).get(id)?.help ?? '';
  expect(help('rvBefreiungWunsch')).toContain('in genau diesem Minijob schon befreit');
  expect(help('rvBefreiungWunsch')).toContain('wählen Sie „Ja“: Die Befreiung gilt weiter');
  expect(help('agRvBefreiungEingang')).toContain(
    'Tragen Sie dann den Tag ein, an dem er damals eingegangen ist.',
  );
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
