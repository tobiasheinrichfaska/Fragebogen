// The master-data link (Tobias 2026-11-03): firm policies on conditional questions are filled as
// soon as the question appears and follow the case while nobody changes them; a new link keeps the
// keys of other forms; one key means the same in every form; the link screen tells which special
// cases the firm data exclude before any person is asked. Fictitious data.
import { join } from 'node:path';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { masterDataOf, mergedMasterData, type MasterData } from '../../src/logic/masterData';
import {
  catalogEntries,
  entriesOutside,
  masterDataCatalog,
  masterDataExclusions,
  masterDataInput,
  masterDataNotAsked,
  unknownMasterDataKeys,
  type MasterDataEntry,
} from '../../src/logic/masterDataCatalog';
import {
  fragmentOf,
  masterDataFragment,
  masterDataLinkBase,
  parseMasterDataFragment,
} from '../../src/logic/masterDataLink';
import type { FieldValue } from '../../src/logic/model';
import { currentPart } from '../../src/logic/questionnaire';
import {
  answer,
  currentStep,
  enterRole,
  fillMasterData,
  filledFromLink,
  goTo,
  nextStep,
  startSession,
  stepsFor,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import { QUESTIONNAIRE_ID } from '../support/sample';

const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
const { definition } = form;
const definitionFile = (dir: string) =>
  definitionFiles(dir).filter((file) => file.file.endsWith('.json'));
const allForms: RegisteredForm[] = [
  ...definitionFile(FORMS_DIR),
  ...definitionFile(DRAFTS_DIR),
].map((file) => registeredFrom(readJson(file.path)));
const latest = (forms: readonly RegisteredForm[]) => {
  const newest = new Map<string, RegisteredForm>();
  for (const candidate of forms) {
    const known = newest.get(candidate.definition.id);
    if (!known || known.definition.version < candidate.definition.version) {
      newest.set(candidate.definition.id, candidate);
    }
  }
  return [...newest.values()];
};

const POLICY: MasterData = {
  firma: 'Beispiel Gastro GmbH',
  tarifvertrag: 'Manteltarifvertrag Beispielbranche',
  betriebsstaette: 'Filiale Beispielstadt',
  gefahrtarifstelle: '12',
  lohnsteuerMinijob: 'pauschal2',
  abwaelzungMinijob: 'ja',
  lohnsteuerAushilfe: 'pauschal25',
  abwaelzungAushilfe: 'nein',
  mandantennummer: '99999',
};

function must(result: SessionResult): Session {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(' ')}`);
  return result.session;
}

function employerWithLink(record: MasterData): Session {
  const entered = must(enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber'));
  const filled = fillMasterData(entered, record);
  if (!filled.ok) throw new Error('no draft');
  return filled.session;
}

const value = (s: Session, id: string): FieldValue | undefined =>
  currentPart(s.questionnaire, 'arbeitgeber')?.data[id];

describe('filling the link into the Personalfragebogen', () => {
  it('fills the always asked firm data at once and the wage tax when the Minijob is chosen', () => {
    let s = employerWithLink(POLICY);
    expect(value(s, 'agTarif')).toBe('Manteltarifvertrag Beispielbranche');
    expect(value(s, 'agBetriebsstaette')).toBe('Filiale Beispielstadt');
    expect(value(s, 'agGefahrtarif')).toBe('12');
    // Before the kind of employment is known, the wage-tax question does not exist yet.
    expect(value(s, 'agBesteuerung')).toBeUndefined();
    s = must(answer(s, 'agBeschaeftigungsart', 'minijob'));
    expect(value(s, 'agBesteuerung')).toBe('pauschal2');
    // The filled answer opens the next question, which the link fills too.
    expect(value(s, 'agPauschalsteuerAbgewaelzt')).toBe(true);
    expect(filledFromLink(s, 'agBesteuerung')).toBe(true);
    expect(filledFromLink(s, 'agBeschaeftigungsart')).toBe(false);
  });

  it('follows the case while nobody changed the value, and clears it when no case applies', () => {
    let s = must(answer(employerWithLink(POLICY), 'agBeschaeftigungsart', 'minijob'));
    s = must(answer(s, 'agBeschaeftigungsart', 'kurzfristig'));
    expect(value(s, 'agBesteuerung')).toBe('pauschal25');
    expect(value(s, 'agPauschalsteuerAbgewaelzt')).toBe(false);
    s = must(answer(s, 'agBeschaeftigungsart', 'pruefen'));
    // Back to never answered (Part.preset): asked again, and a later case may fill it.
    expect(value(s, 'agBesteuerung')).toBeUndefined();
    expect(filledFromLink(s, 'agBesteuerung')).toBe(false);
  });

  it('never touches an answer the employer changed or cleared', () => {
    let s = must(answer(employerWithLink(POLICY), 'agBeschaeftigungsart', 'minijob'));
    s = must(answer(s, 'agBesteuerung', 'elstam'));
    s = must(answer(s, 'agBeschaeftigungsart', 'kurzfristig'));
    expect(value(s, 'agBesteuerung')).toBe('elstam');
    s = must(answer(s, 'agTarif', null));
    s = must(answer(s, 'agBeschaeftigungsart', 'minijob'));
    expect(value(s, 'agTarif')).toBeNull();
    expect(value(s, 'agBesteuerung')).toBe('elstam');
  });

  it('reports a value that does not fit the case once, with the question and the reason', () => {
    let s = employerWithLink({ lohnsteuerMinijob: 'pauschal25' });
    const result = answer(s, 'agBeschaeftigungsart', 'minijob');
    expect(result.ok && result.warnings).toEqual([
      'Art der Lohnsteuer: Bitte eine der angebotenen Möglichkeiten wählen.',
    ]);
    s = must(result);
    expect(value(s, 'agBesteuerung')).toBeUndefined();
    const again = answer(s, 'agTarif', 'Haustarif');
    expect(again.ok && again.warnings).toEqual([]);
  });

  // Audit 2026-12-24: the Minijob's flat rate stayed as the preselected tax of the short-term job.
  it('takes the old case’s value out when the link’s value for the new case is refused', () => {
    const start = employerWithLink({ ...POLICY, lohnsteuerAushilfe: 'pauschal20' });
    let s = must(answer(start, 'agBeschaeftigungsart', 'minijob'));
    expect(value(s, 'agBesteuerung')).toBe('pauschal2');
    const changed = answer(s, 'agBeschaeftigungsart', 'kurzfristig');
    expect(changed.ok && changed.warnings).toEqual([
      'Art der Lohnsteuer: Bitte eine der angebotenen Möglichkeiten wählen.',
    ]);
    s = must(changed);
    expect(value(s, 'agBesteuerung')).toBeUndefined();
    expect(filledFromLink(s, 'agBesteuerung')).toBe(false);
    // Reported once, and back in its case the link fills it again.
    const again = answer(s, 'agTarif', 'Haustarif');
    expect(again.ok && again.warnings).toEqual([]);
    s = must(answer(must(again), 'agBeschaeftigungsart', 'minijob'));
    expect(value(s, 'agBesteuerung')).toBe('pauschal2');
  });

  it('keeps an answer given before the link was read', () => {
    let s = must(enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber'));
    s = must(answer(s, 'agTarif', 'Haustarif'));
    const filled = fillMasterData(s, POLICY);
    expect(filled.ok && value(filled.session, 'agTarif')).toBe('Haustarif');
  });
});

describe('a corrected link opened with an interrupted questionnaire', () => {
  // Audit 2026-12-24: the first question was shown again, and the first "Weiter" stayed on it.
  it('goes on at the first open question when it takes away the one the draft stopped at', () => {
    const begun = employerWithLink({ firma: 'Beispiel GmbH', landwirtschaft: 'ja' });
    const stopped = goTo(begun, 'question:agFamilieLandwirtschaft');
    expect(currentStep(stopped)?.key).toBe('question:agFamilieLandwirtschaft');
    const filled = fillMasterData(stopped, { firma: 'Beispiel GmbH', landwirtschaft: 'nein' });
    if (!filled.ok) throw new Error('no draft');
    const { session } = filled;
    expect(value(session, 'agLandwirtschaft')).toBe(false);
    const open = stepsFor(session).find((s) => s.kind === 'question' && s.state === 'open');
    expect(open?.key).not.toBe('question:agFirma');
    expect(session.stepKey).toBe(open?.key);
    expect(currentStep(nextStep(session))?.key).not.toBe(open?.key);
  });

  it('keeps the step when it is still there', () => {
    const begun = employerWithLink({ firma: 'Beispiel GmbH', landwirtschaft: 'ja' });
    const stopped = goTo(begun, 'question:agLandwirtschaft');
    const filled = fillMasterData(stopped, { firma: 'Beispiel GmbH', landwirtschaft: 'nein' });
    expect(filled.ok && filled.session.stepKey).toBe('question:agLandwirtschaft');
  });
});

// Audit 2026-12-24: a key the link of this session does not hold was taken for a changed case, so
// the link of another form (it carries only its own keys) wiped what the first link had filled — the
// firm attributes fell back to the form's „Nein“, without a word.
describe('another form’s link opened with an interrupted Personalfragebogen', () => {
  /** The questionnaire opened again: the marks stay in the draft, the session's `fills` do not. */
  const reopened = (s: Session): Session => {
    const next: Session = { ...s };
    Reflect.deleteProperty(next, 'masterData');
    return next;
  };
  const withRecord = (s: Session, record: MasterData): Session => {
    const filled = fillMasterData(s, record);
    if (!filled.ok) throw new Error('no draft');
    return filled.session;
  };
  const OTHER_LINK: MasterData = { firma: 'Beispiel Gastro GmbH', betriebsnummer: '12345671' };

  it('keeps the values that link says nothing about, still marked as the first link’s', () => {
    const first = employerWithLink({
      ...POLICY,
      sozialkasse: 'ja',
      landwirtschaft: 'ja',
      auslandSv: 'ja',
    });
    const s = withRecord(reopened(first), OTHER_LINK);
    expect(value(s, 'agSozialkasse')).toBe('ja');
    expect(value(s, 'agLandwirtschaft')).toBe(true);
    expect(value(s, 'agAuslandSvBetrieb')).toBe(true);
    expect(value(s, 'agTarif')).toBe('Manteltarifvertrag Beispielbranche');
    expect(value(s, 'agBetriebsstaette')).toBe('Filiale Beispielstadt');
    expect(value(s, 'agGefahrtarif')).toBe('12');
    expect(filledFromLink(s, 'agLandwirtschaft')).toBe(true);
    expect(value(s, 'agBetriebsnummer')).toBe('12345671');
  });

  it.each<[string, MasterData]>([
    ['without the keys of the case', OTHER_LINK],
    ['with the same value for the case', { ...OTHER_LINK, abwaelzungMinijob: 'ja' }],
  ])('keeps a value of its case, and clears it once the case changes (%s)', (_label, link) => {
    const minijob = must(answer(employerWithLink(POLICY), 'agBeschaeftigungsart', 'minijob'));
    let s = withRecord(reopened(minijob), link);
    expect(value(s, 'agBesteuerung')).toBe('pauschal2');
    expect(value(s, 'agPauschalsteuerAbgewaelzt')).toBe(true);
    s = must(answer(s, 'agBeschaeftigungsart', 'kurzfristig'));
    expect(value(s, 'agBesteuerung')).toBeUndefined();
    // The flat rate opens the question again: the Minijob's answer is not one for this case.
    s = must(answer(s, 'agBesteuerung', 'pauschal25'));
    expect(value(s, 'agPauschalsteuerAbgewaelzt')).toBeUndefined();
  });

  it('leaves a kept or repeated link value empty once it is taken out', () => {
    let s = withRecord(reopened(employerWithLink(POLICY)), POLICY);
    s = must(answer(s, 'agTarif', null));
    expect(value(s, 'agTarif')).toBeNull();
  });
});

describe('the link for next time', () => {
  it('keeps the keys of other forms and lets the current answers win', () => {
    // Bug of 2026-11-03: the summary built the link from this form alone, so a bookmark made in the
    // Personalfragebogen lost the Monatsmeldung's Mandantennummer.
    let s = must(answer(employerWithLink(POLICY), 'agBeschaeftigungsart', 'minijob'));
    s = must(answer(s, 'agFirma', 'Beispiel Gastro und Partner GmbH'));
    const data = currentPart(s.questionnaire, 'arbeitgeber')?.data ?? {};
    const merged = mergedMasterData(s.masterData?.record, definition, 'arbeitgeber', data);
    expect(merged).toMatchObject({
      mandantennummer: '99999',
      firma: 'Beispiel Gastro und Partner GmbH',
      lohnsteuerMinijob: 'pauschal2',
      abwaelzungMinijob: 'ja',
      lohnsteuerAushilfe: 'pauschal25',
    });
    expect(masterDataFragment(merged).ok).toBe(true);
  });

  it('takes a conditional answer under the key of its case, only while it is asked', () => {
    let s = must(enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber'));
    s = must(answer(s, 'agBeschaeftigungsart', 'kurzfristig'));
    s = must(answer(s, 'agBesteuerung', 'pauschal25'));
    const data = () => currentPart(s.questionnaire, 'arbeitgeber')?.data ?? {};
    expect(masterDataOf(definition, 'arbeitgeber', data())).toMatchObject({
      lohnsteuerAushilfe: 'pauschal25',
    });
    // A Minijob with the helpers' flat rate does not fit the Minijob case: left out of the link.
    s = must(answer(s, 'agBeschaeftigungsart', 'minijob'));
    expect(masterDataOf(definition, 'arbeitgeber', data())).not.toHaveProperty('lohnsteuerMinijob');
    // Hidden (not asked for an employment subject to insurance): left out as well.
    s = must(answer(s, 'agBeschaeftigungsart', 'svpflichtig'));
    expect(Object.keys(masterDataOf(definition, 'arbeitgeber', data()))).not.toContain(
      'lohnsteuerAushilfe',
    );
  });
});

describe('the master-data catalogue of all forms', () => {
  it('means the same with every key in every form and version', () => {
    expect(masterDataCatalog(allForms).conflicts).toEqual([]);
  });

  it('lists every key once, the Personalfragebogen first, cases with their own options', () => {
    const catalog = masterDataCatalog(latest(allForms));
    const entries = catalog.groups.flatMap((group) => group.entries);
    const keys = entries.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(catalog.groups[0]?.title).toBe(`Angaben des Arbeitgebers (${definition.title})`);
    const byKey = new Map(entries.map((entry) => [entry.key, entry]));
    expect(byKey.get('firma')?.forms).toEqual(expect.arrayContaining([definition.title]));
    expect((byKey.get('firma')?.forms ?? []).length).toBeGreaterThan(2);
    const minijob = byKey.get('lohnsteuerMinijob');
    expect(minijob?.question).toBe('Lohnsteuer bei Minijobs');
    expect(minijob?.field.options?.map((option) => option.id)).toEqual([
      'elstam',
      'pauschal2',
      'pauschal20',
      'pruefen',
    ]);
    expect(byKey.get('lohnsteuerAushilfe')?.field.options?.map((option) => option.id)).toEqual([
      'elstam',
      'pauschal25',
      'pauschal5',
      'pruefen',
    ]);
    for (const key of ['tarifvertrag', 'betriebsstaette', 'gefahrtarifstelle', 'mandantennummer']) {
      expect(keys).toContain(key);
    }
  });

  it('stores entered values as the link carries them, with the reason for a wrong one', () => {
    const entries = new Map<string, MasterDataEntry>(
      masterDataCatalog(latest(allForms))
        .groups.flatMap((group) => group.entries)
        .map((entry) => [entry.key, entry]),
    );
    const entry = (key: string) => {
      const found = entries.get(key);
      if (!found) throw new Error(key);
      return found;
    };
    expect(masterDataInput(entry('betriebsnummer'), '1234 5671')).toEqual({
      ok: true,
      value: '12345671',
    });
    expect(masterDataInput(entry('privathaushalt'), true)).toEqual({ ok: true, value: 'ja' });
    expect(masterDataInput(entry('firma'), '  Beispiel   GmbH ')).toEqual({
      ok: true,
      value: 'Beispiel GmbH',
    });
    expect(masterDataInput(entry('lohnsteuerMinijob'), 'pauschal25')).toMatchObject({ ok: false });
    expect(masterDataInput(entry('betriebsnummer'), 'abc')).toMatchObject({ ok: false });
  });

  it('names keys no form of the app knows', () => {
    const catalog = masterDataCatalog(latest(allForms));
    expect(unknownMasterDataKeys(catalog, { firma: 'A', kuenftig: 'B' })).toEqual(['kuenftig']);
  });
});

describe('the link screen asks first what the link opens (Tobias 2026-11-05)', () => {
  const sepa = latest(allForms).find((f) => f.definition.id === 'sepa-mandat');
  if (!sepa) throw new Error('no SEPA-Mandat');
  const all = masterDataCatalog(latest(allForms));
  const one = masterDataCatalog([sepa]);

  it('shows only the data of the chosen form, its sections without the form title', () => {
    expect(catalogEntries(one).map((entry) => entry.key)).toEqual([
      'glaeubigerName',
      'glaeubigerStrasse',
      'glaeubigerPlzOrt',
      'glaeubigerLand',
      'glaeubigerId',
      'lastschriftZahlungsart',
    ]);
    expect(one.groups.map((group) => group.title)).toEqual([
      'Zahlungsempfänger',
      'Vertrag und Mandatsreferenz',
    ]);
    expect(all.groups.map((group) => group.title)).toContain(
      'Zahlungsempfänger (SEPA-Basislastschriftmandat)',
    );
  });

  it('names the data of other forms that stay out of that link', () => {
    const outside = entriesOutside(all, one).map((entry) => entry.key);
    expect(outside).toEqual(expect.arrayContaining(['betriebsnummer', 'firma']));
    expect(outside).not.toContain('glaeubigerId');
    expect(outside.length + catalogEntries(one).length).toBe(catalogEntries(all).length);
    expect(entriesOutside(all, all)).toEqual([]);
  });
});

describe('a link of the Kanzlei carries no data of a single Mandant (Tobias 2026-11-05)', () => {
  // The Steuerfreigabe draft had the Mandantennummer as master datum of the Kanzlei — the
  // Kanzlei's bookmark would have carried one client's number into every questionnaire.
  it.each(allForms.map((f) => [`${f.definition.id} ${f.definition.version}`, f] as const))(
    '%s',
    (_name, registered) => {
      const keys = registered.definition.sections
        .flatMap((section) => section.fields)
        .filter((field) => field.role === 'kanzlei')
        .flatMap((field) => [
          ...(field.masterData === undefined ? [] : [field.masterData]),
          ...(field.masterDataCases ?? []).map((c) => c.key),
        ]);
      expect(keys.filter((key) => /^mandant/i.test(key))).toEqual([]);
    },
  );
});

describe('what the firm data exclude before any person is asked', () => {
  const forms = latest(allForms);
  const shown = (record: MasterData) =>
    masterDataExclusions(forms, record).map((e) => [e.form, e.kind, e.message.slice(0, 30)]);

  it('says nothing for an ordinary firm', () => {
    expect(shown({})).toEqual([]);
    expect(shown({ privathaushalt: 'nein', seeschifffahrt: 'nein', betriebsart: 'keine' })).toEqual(
      [],
    );
  });

  it('excludes every questionnaire of a knappschaftlicher Betrieb', () => {
    expect(shown({ betriebsart: 'knappschaft' })).toEqual([
      [definition.title, 'always', 'Beschäftigung in einem knappsc'],
    ]);
  });

  it.each<[string, MasterData, string]>([
    [
      'a private household (Minijobs, helpers)',
      { privathaushalt: 'ja' },
      'Minijob oder kurzfristige Besc',
    ],
    ['a shipping company (on board)', { seeschifffahrt: 'ja' }, 'Beschäftigung an Bord eines Se'],
    ['a farm (family members)', { landwirtschaft: 'ja' }, 'Mitarbeitende(r) Familienangeh'],
    ['a workshop (participants)', { betriebsart: 'werkstatt' }, 'Beschäftigung als behinderter '],
  ])('names the case %s makes possible', (_label, record, message) => {
    expect(shown(record)).toEqual([[definition.title, 'possible', message]]);
  });
});

describe('link addresses', () => {
  it('points a link made in a local file to the hosted app', () => {
    expect(masterDataLinkBase('https://app.example.org/fb/#stammdaten=1', undefined)).toBe(
      'https://app.example.org/fb/',
    );
    expect(masterDataLinkBase('file:///C:/fb/index.html', 'https://app.example.org/fb/')).toBe(
      'https://app.example.org/fb/',
    );
    expect(masterDataLinkBase('file:///C:/fb/index.html#x', undefined)).toBe(
      'file:///C:/fb/index.html',
    );
  });

  it('reads a pasted link or a bare fragment', () => {
    const pasted = '  https://app.example.org/#stammdaten=1&firma=Beispiel+GmbH ';
    expect(fragmentOf(pasted)).toBe('#stammdaten=1&firma=Beispiel+GmbH');
    expect(parseMasterDataFragment(fragmentOf(pasted))).toEqual({
      ok: true,
      data: { firma: 'Beispiel GmbH' },
    });
    expect(fragmentOf('stammdaten=1&firma=A')).toBe('stammdaten=1&firma=A');
  });
});

// Audit 2026-12-25: „Sozialkassen“ in the link without the „Ja“ before it were never entered, and
// nobody was told.
describe('what the link holds but the form will not ask', () => {
  const forms = latest(allForms);
  const named = (record: MasterData) =>
    masterDataNotAsked(forms, record).map(({ question, when }) => [question, when]);
  const kassen = 'An welchen Sozialkassen nimmt Ihr Betrieb teil?';
  const yes =
    'bei „Nimmt Ihr Betrieb an einem Sozialkassenverfahren teil, zum Beispiel SOKA-BAU, Maler und Lackierer oder Gerüstbau?“ „Ja“ gewählt ist';

  it('names it with its condition, the form’s own preselection counted', () => {
    expect(named({ sozialkassen: 'sokaBau' })).toEqual([[kassen, yes]]);
    expect(named({ sozialkassen: 'sokaBau', sozialkasse: 'nein' })).toEqual([[kassen, yes]]);
    expect(named({ sozialkassen: 'sokaBau', sozialkasse: 'ja' })).toEqual([]);
  });

  it('names the first of a chain only: with it the follow-up is asked, too', () => {
    const record = { sozialkassen: 'andere', sozialkasseAndere: 'Beispielkasse' };
    expect(named(record)).toEqual([[kassen, yes]]);
    expect(named({ ...record, sozialkasse: 'ja' })).toEqual([]);
    expect(named({ sozialkasse: 'ja', sozialkasseAndere: 'Beispielkasse' })).toEqual([
      [
        'Wie heißt die andere Sozialkasse?',
        `bei „${kassen}“ „Eine andere Sozialkasse“ angekreuzt ist`,
      ],
    ]);
  });

  it('says nothing about an empty entry or one that rests on questions outside the link', () => {
    expect(named({})).toEqual([]);
    expect(named(POLICY)).toEqual([]);
    expect(named({ betriebsnummer: '12345671', steuernummer: '12/345/67890' })).toEqual([]);
  });
});
