// The master-data link (Tobias 2026-11-03): firm policies on conditional questions are filled as
// soon as the question appears and follow the case while nobody changes them; a new link keeps the
// keys of other forms; one key means the same in every form; the link screen tells which special
// cases the firm data exclude before any person is asked. Fictitious data.
import { join } from 'node:path';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import {
  fieldKey,
  holdsOtherMasterData,
  joinedMasterData,
  linkDataFor,
  masterDataForRole,
  masterDataKeysOf,
  masterDataOf,
  masterDataRolesText,
  mergedMasterData,
  presettableFields,
  RETIRED_MASTER_DATA,
  unusableFieldKeys,
  type MasterData,
} from '../../src/logic/masterData';
import {
  catalogEntries,
  entriesOutside,
  masterDataCatalog,
  masterDataExclusions,
  masterDataInput,
  masterDataNotAsked,
  presettableEntries,
  unknownMasterDataKeys,
  withoutEntry,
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
  formVersion,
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

  it('keeps the step when it is still to be asked', () => {
    const begun = employerWithLink({ firma: 'Beispiel GmbH', landwirtschaft: 'ja' });
    const stopped = goTo(begun, 'question:agVorname');
    const filled = fillMasterData(stopped, { firma: 'Beispiel GmbH', landwirtschaft: 'nein' });
    expect(filled.ok && filled.session.stepKey).toBe('question:agVorname');
  });

  it('goes on at the first open question when it answers the one the draft stopped at', () => {
    const begun = employerWithLink({ firma: 'Beispiel GmbH' });
    const stopped = goTo(begun, 'question:agLandwirtschaft');
    const filled = fillMasterData(stopped, { firma: 'Beispiel GmbH', landwirtschaft: 'nein' });
    if (!filled.ok) throw new Error('no draft');
    expect(filled.session.stepKey).toBe('question:agBetriebsnummer');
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
    for (const key of ['betriebsnummer', 'betriebsstaette', 'landwirtschaft', 'mandantennummer']) {
      expect(keys).toContain(key);
    }
    // Tobias 2026-12-26: what the Kanzlei has of every firm is no longer asked.
    expect(keys.filter((key) => Object.hasOwn(RETIRED_MASTER_DATA, key))).toEqual([]);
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
  // The last version with the Sozialkassen, whose names rest on another entry of the link.
  const forms = [formVersion('personalfragebogen', '1.5.0')];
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

// Tobias 2026-12-26: „Können wir den Stammdaten-Link so bauen, dass er beliebige Informationen als
// Vorbelegung akzeptiert?“ — `feld.<field id>`, for the form the link opens.
describe('any other question of the form as a preselection', () => {
  const current = formVersion('personalfragebogen', '1.4.0');
  const ids = (id: string, version: string) =>
    presettableFields(formVersion(id, version).definition).map((field) => field.id);
  const LINK: MasterData = {
    firma: 'Beispiel GmbH',
    [fieldKey('agUrlaubstage')]: '28,5',
    [fieldKey('agBefristet')]: 'nein',
  };
  const opened = (record: MasterData, form = current): SessionResult & { ok: true } => {
    const filled = fillMasterData(
      must(enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber')),
      record,
    );
    if (!filled.ok) throw new Error('no draft');
    return { ok: true, session: filled.session, warnings: filled.skipped };
  };
  const marks = (s: Session) => currentPart(s.questionnaire, 'arbeitgeber')?.preset ?? {};

  describe('which questions', () => {
    it('never those of the person who only declares for themself, in any version', () => {
      const declaring = new Set(['person', 'gesetzlicheVertretung', 'kontoinhaber', 'mandant']);
      const roles = allForms.flatMap(({ definition: def }) =>
        presettableFields(def).map((field) => field.role),
      );
      expect(roles.filter((role) => declaring.has(role))).toEqual([]);
      expect(new Set(roles)).toEqual(new Set(['arbeitgeber', 'kanzlei', 'aussteller']));
    });

    it('single answers only, none with a key of its own and none from another station', () => {
      const fields = allForms.flatMap(({ definition: def }) => presettableFields(def));
      expect(fields.length).toBeGreaterThan(500);
      for (const field of fields) {
        expect(['repeatGroup', 'calendar', 'file']).not.toContain(field.type);
        expect(masterDataKeysOf(field)).toEqual([]);
        expect(field.fromRole).toBeUndefined();
        expect(field.computed).toBeUndefined();
      }
      const own = ids('personalfragebogen', '1.4.0');
      expect(own).toEqual(expect.arrayContaining(['agUrlaubstage', 'agBefristet']));
      for (const id of ['agFirma', 'agSozialkassen', 'agEinmalzahlungen', 'agVorname']) {
        expect(own, id).not.toContain(id);
      }
    });

    it('those of the station that hands on a form without master data, and of a single role', () => {
      expect(ids('steuerfreigabe', '1.2.0').length).toBeGreaterThan(5);
      expect(ids('eigenbeleg', '0.1.0').length).toBeGreaterThan(20);
    });
  });

  it('fills them like master data: marked as the link’s, normalised, never over an answer', () => {
    let s = opened(LINK).session;
    expect(value(s, 'agFirma')).toBe('Beispiel GmbH');
    expect(value(s, 'agUrlaubstage')).toBe('28.5');
    expect(value(s, 'agBefristet')).toBe(false);
    expect(marks(s)).toMatchObject({ agUrlaubstage: 'link', agBefristet: 'link' });
    expect(filledFromLink(s, 'agUrlaubstage')).toBe(true);
    s = must(answer(s, 'agUrlaubstage', '30'));
    s = must(answer(s, 'agBefristet', null));
    const again = fillMasterData(s, LINK);
    expect(again.ok && value(again.session, 'agUrlaubstage')).toBe('30.0');
    expect(again.ok && value(again.session, 'agBefristet')).toBeNull();
  });

  it('replaces the preselection of the form, still only a preselection', () => {
    const plain = must(enterRole(startSession(current, QUESTIONNAIRE_ID), 'arbeitgeber'));
    expect(value(plain, 'agAnlass')).toBe('neueinstellung');
    const s = opened({ [fieldKey('agAnlass')]: 'aenderung' }).session;
    expect(value(s, 'agAnlass')).toBe('aenderung');
    expect(marks(s)).toMatchObject({ agAnlass: 'link' });
  });

  it('fills a conditional question once it comes', () => {
    let s = opened({ [fieldKey('agStundenlohn')]: '15' }).session;
    expect(value(s, 'agStundenlohn')).toBeUndefined();
    s = must(answer(s, 'agEntgeltArt', 'stundenlohn'));
    expect(value(s, 'agStundenlohn')).toBe('15.00');
    expect(filledFromLink(s, 'agStundenlohn')).toBe(true);
  });

  // Tobias 2026-12-26: what the link answers is not asked again; the summary shows it.
  it('asks none of them again with „Weiter“', () => {
    let s = opened(LINK).session;
    const seen: string[] = [];
    for (let i = 0; i < 200 && currentStep(s)?.kind !== 'summary'; i++) {
      seen.push(currentStep(s)?.key ?? '');
      s = nextStep(s);
    }
    expect(seen).toContain('question:agVorname');
    const steps = stepsFor(s).map((step) => step.key);
    for (const id of ['agFirma', 'agUrlaubstage', 'agBefristet']) {
      expect(seen).not.toContain(`question:${id}`);
      expect(steps).toContain(`question:${id}`);
    }
  });

  it('reports a value the question refuses, with the question and the reason', () => {
    const s = opened({
      [fieldKey('agUrlaubstage')]: 'viele',
      [fieldKey('agBefristet')]: 'vielleicht',
      [fieldKey('agBeschaeftigungsart')]: 'ehrenamt',
    });
    const label = (id: string) =>
      current.definition.sections.flatMap((x) => x.fields).find((f) => f.id === id)?.label ?? id;
    expect(s.warnings).toHaveLength(3);
    for (const id of ['agUrlaubstage', 'agBefristet', 'agBeschaeftigungsart']) {
      expect(s.warnings.join(' ')).toContain(`${label(id)}: `);
    }
    expect(value(s.session, 'agUrlaubstage')).toBeUndefined();
  });

  it('names what this version of the form cannot use, dropping nothing silently', () => {
    const record: MasterData = {
      ...LINK,
      kuenftig: 'x',
      [fieldKey('gibtEsNicht')]: 'x',
      [fieldKey('familienname')]: 'Muster',
      [fieldKey('agFirma')]: 'Beispiel GmbH',
      [fieldKey('agEinmalzahlungen')]: 'x',
    };
    expect(unusableFieldKeys(current.definition, record)).toEqual([
      'agEinmalzahlungen',
      'agFirma',
      'familienname',
      'gibtEsNicht',
    ]);
    expect(unusableFieldKeys(current.definition, LINK)).toEqual([]);
    const s = opened(record).session;
    expect(value(s, 'agEinmalzahlungen')).toBeUndefined();
    expect(currentPart(must(enterRole(s, 'person')).questionnaire, 'person')?.data).not.toContain(
      'Muster',
    );
  });

  it('holds for the form the link opens alone', () => {
    const link = { data: LINK, form: 'personalfragebogen' };
    expect(linkDataFor(link, 'personalfragebogen')).toEqual(LINK);
    expect(linkDataFor(link, 'dienstwagen')).toEqual({ firma: 'Beispiel GmbH' });
    expect(linkDataFor({ data: undefined }, 'dienstwagen')).toBeUndefined();
  });

  it('names the part the link fills, also by such a value alone', () => {
    const record: MasterData = { [fieldKey('erklaerungen')]: 'est' };
    const consent = formVersion('steuerfreigabe', '1.2.0').definition;
    expect(masterDataRolesText(consent)).toBe('');
    const key = fieldKey(presettableFields(consent)[0]?.id ?? '');
    expect(masterDataRolesText(consent, { [key]: 'x' })).toBe('„Kanzlei“');
    expect(masterDataForRole(consent, 'kanzlei', { [key]: 'x' })).toBe(true);
    expect(masterDataForRole(consent, 'mandant', { [key]: 'x' })).toBe(false);
    expect(masterDataRolesText(current.definition, record)).toBe('');
  });

  it('keeps them in the link for next time as they were there, never an answer of this person', () => {
    let s = opened(LINK).session;
    s = must(answer(s, 'agUrlaubstage', '30'));
    s = must(answer(s, 'agEntgeltArt', 'stundenlohn'));
    s = must(answer(s, 'agStundenlohn', '17,50'));
    const data = currentPart(s.questionnaire, 'arbeitgeber')?.data ?? {};
    const merged = mergedMasterData(s.masterData?.record, current.definition, 'arbeitgeber', data);
    expect(merged[fieldKey('agUrlaubstage')]).toBe('28,5');
    expect(Object.keys(merged)).not.toContain(fieldKey('agStundenlohn'));
    expect(Object.values(merged)).not.toContain('17.50');
    const bare = mergedMasterData(undefined, current.definition, 'arbeitgeber', data);
    expect(Object.keys(bare).filter((key) => key.startsWith('feld.'))).toEqual([]);
  });

  it('says nothing about the firm: another value is another person', () => {
    const s = must(answer(opened(LINK).session, 'agUrlaubstage', '30'));
    expect(holdsOtherMasterData(s.questionnaire, current, LINK)).toBe(false);
    const other = { ...LINK, firma: 'Andere GmbH' };
    expect(holdsOtherMasterData(s.questionnaire, current, other)).toBe(true);
    const visit = { ...LINK, [fieldKey('agUrlaubstage')]: '26' };
    // Another template (audit 2026-12-27): nobody would be asked about its answers, so this one's stay.
    expect(joinedMasterData(LINK, visit, s.questionnaire, current)).toEqual(LINK);
    expect(joinedMasterData(LINK, other, s.questionnaire, current)).toBeUndefined();
  });

  describe('on the link screen', () => {
    it('lists them in form order with question and help, a repeated question with its label', () => {
      const entries = presettableEntries(current.definition);
      expect(entries.map(({ field }) => field.id)).toEqual(ids('personalfragebogen', '1.4.0'));
      expect(new Set(entries.map(({ name }) => name)).size).toBe(entries.length);
      expect(entries.find(({ key }) => key === 'feld.agUrlaubstage')).toMatchObject({
        question: 'Wie viele Urlaubstage stehen der Person im Jahr zu?',
        name: 'Wie viele Urlaubstage stehen der Person im Jahr zu?',
        forms: [current.definition.title],
      });
    });

    it('leaves out of a question the answers it names, which nobody gave yet', () => {
      const entries = latest(allForms).flatMap(({ definition: def }) => presettableEntries(def));
      const texts = entries.flatMap(({ question, help = '' }) => [question, help]);
      expect(texts.length).toBeGreaterThan(100);
      expect(texts.filter((text) => /[{}]/.test(text))).toEqual([]);
      // Audit 2026-12-26: taken out without a trace, the sentence read „identisch mit oder abweichend?“.
      expect(texts).toContain(
        'Ist die Kontoinhaberin oder der Kontoinhaber identisch mit … oder abweichend?',
      );
    });

    it('says what holds without the entry', () => {
      const entries = [
        ...presettableEntries(current.definition),
        ...catalogEntries(masterDataCatalog([current])),
      ];
      const without = (id: string) => {
        const entry = entries.find(({ field }) => field.id === id);
        return entry && withoutEntry(entry);
      };
      expect(without('agAnlass')).toBe(
        'wird im Fragebogen gefragt, vorbelegt mit „Neueinstellung“',
      );
      expect(without('agSozialkasse')).toBe('wird im Fragebogen gefragt, vorbelegt mit „Nein“');
      expect(without('agFirma')).toBe('wird im Fragebogen gefragt');
      // Audit 2026-12-26: the one comes only after a „Ja“ before it, the other not with Vorruhestandsgeld.
      const maybe = 'wird im Fragebogen gefragt, falls die Frage dort vorkommt';
      expect(without('agSozialkassen')).toBe(maybe);
      expect(without('agUrlaubstage')).toBe(maybe);
    });

    it('leaves such keys to the form the link opens: no master data nobody knows', () => {
      const record = { ...LINK, kuenftig: 'B' };
      expect(unknownMasterDataKeys(masterDataCatalog([current]), record)).toEqual(['kuenftig']);
    });

    it('names what the values together exclude and what will not be asked', () => {
      const change = { [fieldKey('agAenderungWas')]: 'Die Arbeitszeit' };
      const asked = { ...change, [fieldKey('agAnlass')]: 'aenderung' };
      const never = { ...change, [fieldKey('agAnlass')]: 'neueinstellung' };
      expect(masterDataNotAsked([current], never).map(({ question }) => question)).toEqual([
        'Was ändert sich?',
      ]);
      expect(masterDataNotAsked([current], asked)).toEqual([]);
      // Audit 2026-12-26: not in the link either, „Neueinstellung“ is what the form preselects.
      expect(masterDataNotAsked([current], change).map(({ question }) => question)).toEqual([
        'Was ändert sich?',
      ]);
      const board = { seeschifffahrt: 'ja', [fieldKey('agAnBord')]: 'ja' };
      expect(masterDataExclusions([current], board)).toEqual([
        expect.objectContaining({ kind: 'always' }),
      ]);
      expect(masterDataExclusions([current], { seeschifffahrt: 'ja' })).toEqual([
        expect.objectContaining({ kind: 'possible' }),
      ]);
    });
  });
});
