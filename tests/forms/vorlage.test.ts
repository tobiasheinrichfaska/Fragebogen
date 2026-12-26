// „Vorlage erstellen“ (Tobias 2026-12-26): from the answers given so far to a link that opens a new
// questionnaire with them, without what is about this one person. Invented data.
import {
  fieldKey,
  offersTemplate,
  templateOf,
  type MasterData,
  type Template,
} from '../../src/logic/masterData';
import { masterDataFragment, parseMasterDataFragment } from '../../src/logic/masterDataLink';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { currentPart } from '../../src/logic/questionnaire';
import {
  answer,
  enterRole,
  fillMasterData,
  editFromSummary,
  goTo,
  leaveRole,
  neverShown,
  nextStep,
  previousStep,
  startSession,
  stepBack,
  stepsFor,
  type Session,
} from '../../src/logic/session';
import { formVersion } from '../support/formFiles';
import { QUESTIONNAIRE_ID } from '../support/sample';

const form = formVersion('personalfragebogen', '1.6.0');
const AUSHILFE = {
  agFirma: 'Beispiel Bau GmbH',
  agSozialkasse: 'ja',
  agFamilienname: 'Musterfrau',
  agVorname: 'Erika',
  agBeschaeftigungsbeginn: '01.02.2027',
  agEntgeltArt: 'stundenlohn',
  agStundenlohn: '15,50',
  agBeschaeftigungsart: 'minijob',
  agBesteuerung: 'pauschal2',
  agUrlaubstage: '28',
};

function filled(values: Record<string, unknown>, target: RegisteredForm = form): Session {
  const entered = enterRole(startSession(target, QUESTIONNAIRE_ID), 'arbeitgeber');
  if (!entered.ok) throw new Error(entered.message);
  return Object.entries(values).reduce((s, [id, raw]) => {
    const result = answer(s, id, raw);
    if (!result.ok) throw new Error(`${id}: ${result.message} ${result.detail.join(', ')}`);
    return result.session;
  }, entered.session);
}
const made = (s: Session, remembered?: MasterData): Template =>
  templateOf(s.questionnaire, s.form.definition, form.definition, remembered ?? {});

it('holds what repeats and leaves out what is about this person', () => {
  const { data, personal } = made(filled(AUSHILFE));
  expect(data).toMatchObject({
    firma: 'Beispiel Bau GmbH',
    sozialkasse: 'ja',
    lohnsteuerMinijob: 'pauschal2',
    [fieldKey('agStundenlohn')]: '15.50',
    [fieldKey('agBeschaeftigungsart')]: 'minijob',
  });
  expect(personal).toEqual(
    expect.arrayContaining(['agFamilienname', 'agVorname', 'agBeschaeftigungsbeginn']),
  );
  expect(JSON.stringify(data)).not.toMatch(/Musterfrau|Erika|2027-02-01/);
});

it('opens a new questionnaire with exactly these answers, which stay preselections', () => {
  const source = filled(AUSHILFE);
  const { data } = made(source);
  const link = masterDataFragment(data, form.definition.id);
  if (!link.ok) throw new Error('no link');
  const read = parseMasterDataFragment(link.fragment);
  if (!read?.ok) throw new Error('not read');
  expect(read.form).toBe('personalfragebogen');
  const entered = enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber');
  if (!entered.ok) throw new Error(entered.message);
  const opened = fillMasterData(entered.session, read.data ?? {});
  if (!opened.ok) throw new Error('not filled');
  expect(opened.skipped).toEqual([]);
  const now = currentPart(opened.session.questionnaire, 'arbeitgeber');
  const was = currentPart(source.questionnaire, 'arbeitgeber');
  for (const id of ['agFirma', 'agStundenlohn', 'agBeschaeftigungsart', 'agBesteuerung']) {
    expect(now?.data[id], id).toEqual(was?.data[id]);
    expect(now?.preset?.[id], id).toBeDefined();
  }
  expect(now?.data.agFamilienname ?? null).toBeNull();
});

/** Every question „Weiter“ shows from the start of the part to the summary, passing each as it stands. */
function walked(session: Session): string[] {
  const shown: string[] = [];
  let s = session;
  for (let i = 0; i < 300 && s.stepKey !== 'summary'; i++) {
    if (s.stepKey?.startsWith('question:')) shown.push(s.stepKey.slice('question:'.length));
    s = nextStep(s);
  }
  expect(s.stepKey).toBe('summary');
  return shown;
}

/** A new questionnaire begun with the template made of `source`, at its first step. */
function begunWith(source: Session): { opened: Session; data: MasterData } {
  const unseen = (role: string) => neverShown(source, role);
  const { data } = templateOf(source.questionnaire, form.definition, form.definition, {}, unseen);
  const entered = enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber');
  if (!entered.ok) throw new Error(entered.message);
  const opened = fillMasterData(entered.session, data);
  if (!opened.ok) throw new Error('not filled');
  return { opened: opened.session, data };
}

// Tobias 2026-12-26: „liefert keinen Link, bei dem meine eingegebenen Antworten bereits vorbelegt und da
// sind und damit nicht mehr gefragt werden“: every question came again, for confirmation.
it('does not ask again what the template answers, a „Nein“ like the preselection included', () => {
  const source = filled(AUSHILFE);
  // Walked through with „Weiter“: every preselection has been on the screen.
  let seen = goTo(source, stepsFor(source)[0]?.key ?? '');
  for (let i = 0; i < 300 && seen.stepKey !== 'summary'; i++) seen = nextStep(seen);
  const { opened, data } = begunWith(seen);
  expect(data[fieldKey('agHeimarbeit')]).toBe('nein');
  expect(data.privathaushalt).toBe('nein');
  const asked = walked(opened);
  for (const key of Object.keys(data)) {
    const id = key.startsWith('feld.') ? key.slice('feld.'.length) : undefined;
    if (id !== undefined) expect(asked).not.toContain(id);
  }
  for (const id of ['agFirma', 'agPrivathaushalt', 'agBesteuerung', 'agHeimarbeit'])
    expect(asked).not.toContain(id);
  // What is about the person comes, and what nobody has answered.
  expect(asked[0]).toBe('agFamilienname');
  expect(asked).toEqual(
    expect.arrayContaining(['agVorname', 'agAnlass', 'agBeschaeftigungsbeginn', 'agKostenstelle']),
  );
  // „Zurück“ is locked there: nothing stands before it that is still asked.
  expect(stepBack(opened)).toBeUndefined();
  expect(stepBack(nextStep(opened))?.key).toBe('question:agFamilienname');
  // Nothing is lost: the summary can change it, and „Zurück“ from there does not lead into it.
  const change = editFromSummary(goTo(opened, 'summary'), 'agFirma');
  expect(change.stepKey).toBe('question:agFirma');
  expect(nextStep(change).stepKey).toBe('summary');
  const back = previousStep(goTo(opened, 'summary')).stepKey?.slice('question:'.length);
  expect(back).toBe(asked.at(-1));
});

it('holds no preselection nobody has looked at: that question still comes', () => {
  const { opened, data } = begunWith(filled(AUSHILFE));
  expect(data).not.toHaveProperty(fieldKey('agHeimarbeit'));
  expect(data).not.toHaveProperty('privathaushalt');
  const asked = walked(opened);
  // One page for several questions stays whole while one of them is still to be asked.
  expect(asked).toEqual(expect.arrayContaining(['agPrivathaushalt', 'agHeimarbeit']));
  expect(asked).not.toContain('agStundenlohn');
});

it('asks again once the answer that opened a question is changed and the link has none for it', () => {
  const { opened } = begunWith(filled(AUSHILFE));
  const change = editFromSummary(goTo(opened, 'summary'), 'agEntgeltArt');
  const changed = answer(change, 'agEntgeltArt', 'monatsentgelt');
  if (!changed.ok) throw new Error(changed.message);
  expect(nextStep(changed.session).stepKey).toBe('question:agMonatsentgelt');
});

it('leaves out what is hidden by now and what is about the person, though preselected', () => {
  const s = [['agBeschaeftigungsart', 'svpflichtig']].reduce((before, [id = '', raw]) => {
    const result = answer(before, id, raw);
    if (!result.ok) throw new Error(result.message);
    return result.session;
  }, filled(AUSHILFE));
  const { data } = made(s);
  expect(data).not.toHaveProperty(fieldKey('agAnlass'));
  expect(data).not.toHaveProperty(fieldKey('agBefristet'));
  expect(data).not.toHaveProperty('lohnsteuerMinijob');
});

it('keeps what the link of this questionnaire held besides, without what nobody asks any more', () => {
  const remembered = {
    firma: 'Alter Name GmbH',
    glaeubigerId: 'DE98ZZZ09999999999',
    steuernummer: '12/345/67890',
    [fieldKey('agStundenlohn')]: '12.00',
    [fieldKey('agUrlaubstage')]: '30',
  };
  const { data } = made(filled({ ...AUSHILFE, agUrlaubstage: null }), remembered);
  expect(data.firma).toBe('Beispiel Bau GmbH');
  expect(data.glaeubigerId).toBe('DE98ZZZ09999999999');
  expect(data).not.toHaveProperty('steuernummer');
  expect(data[fieldKey('agStundenlohn')]).toBe('15.50');
  // Emptied here, so it is not in the template either.
  expect(data).not.toHaveProperty(fieldKey('agUrlaubstage'));
});

it('works from a questionnaire of the version before, whose link opens the newest', () => {
  const old = filled(
    { ...AUSHILFE, agBetriebsnummer: '12345671', agTarif: 'Beispieltarif' },
    formVersion('personalfragebogen', '1.5.0'),
  );
  const { data } = made(old);
  expect(data[fieldKey('agStundenlohn')]).toBe('15.50');
  expect(data).not.toHaveProperty('tarifvertrag');
});

it('names the tables a link cannot carry', () => {
  const table = form.definition.sections
    .flatMap((section) => section.fields)
    .filter((field) => field.role === 'arbeitgeber' && field.type === 'repeatGroup');
  expect(table.map((field) => field.id)).toContain('agEinmalzahlungen');
  const row = {
    rowId: 'r1',
    ezArt: 'weihnachtsgeld',
    ezBetrag: '200',
    ezMonat: '11',
    ezAnspruch: true,
  };
  expect(made(filled(AUSHILFE)).tables).toEqual([]);
  expect(made(filled({ ...AUSHILFE, agEinmalzahlungen: [row] })).tables).toEqual([
    'agEinmalzahlungen',
  ]);
});

it('is offered only once a station that prepares the questionnaire has begun', () => {
  const fresh = startSession(form, QUESTIONNAIRE_ID);
  expect(offersTemplate(fresh.questionnaire, form.definition)).toBe(false);
  const person = enterRole(fresh, 'person');
  if (!person.ok) throw new Error(person.message);
  expect(offersTemplate(person.session.questionnaire, form.definition)).toBe(false);
  const employer = leaveRole(filled({ agFirma: 'Beispiel Bau GmbH' }));
  expect(offersTemplate(employer.questionnaire, form.definition)).toBe(true);
  // While somebody fills in: the employer, never the person it is about.
  expect(offersTemplate(employer.questionnaire, form.definition, 'arbeitgeber')).toBe(true);
  expect(offersTemplate(employer.questionnaire, form.definition, 'person')).toBe(false);
  // A form that does not say what is personal offers none.
  const older = formVersion('personalfragebogen', '1.5.0').definition;
  expect(offersTemplate(employer.questionnaire, older)).toBe(false);
});

it('never takes in names, dates, numbers of one person, bank details or documents', () => {
  const fields = form.definition.sections.flatMap((section) => section.fields);
  const own = fields.filter((field) => field.role === 'arbeitgeber');
  const named = own.filter(
    (field) => /name|Beginn|Datum|Personalnummer|IBAN/i.test(field.label) || field.type === 'date',
  );
  expect(named.length).toBeGreaterThan(5);
  const open = named.filter((field) => field.personal !== true).map((field) => field.id);
  expect(open).toEqual([]);
});
