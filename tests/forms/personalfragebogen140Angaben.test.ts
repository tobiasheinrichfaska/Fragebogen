// Personalfragebogen 1.4.0: who is asked about children and the chosen Krankenkasse, the kind of
// flat-rate wage tax, the Grad der Behinderung, and texts (audit of December 2026, findings F2.5 to
// F2.11 and later ones). Only the cases that use `before` are held against the published 1.3.0, the
// others check the draft alone; the reasons stand in docs/rechtliches.md § 12. Fictitious persons.
import { fieldsById, missingRequired, visibleFields } from '../../src/logic/form';
import { checkHints, fillingHints } from '../../src/logic/hints';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { availableOptions } from '../../src/logic/optionConditions';
import {
  createQuestionnaire,
  currentPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { definitionFiles, DRAFTS_DIR, readJson } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';
import { assess, type Answers } from '../support/svCase';
import {
  allowance,
  before,
  employer,
  exclusions,
  form,
  hints,
  minijob,
  person,
  praktikum,
  proposals,
  selfEmployed,
  shortTerm,
  student,
  training,
  vorruhestand,
  werkstudent,
  withBoth,
} from '../support/svRegeln';

/** The part of one role with these answers; an answer whose question is not asked is left out. */
function partWith(role: string, answers: Answers, of = form) {
  let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, of), of, role));
  for (const pass of [1, 2]) {
    for (const [id, raw] of Object.entries(answers)) {
      const result = setValue(q, of, role, id, raw);
      if (result.ok) q = result.questionnaire;
      else if (pass === 2 && result.code !== 'fieldNotAvailable') throw new Error(id);
    }
  }
  return q;
}
const dataOf = (role: string, answers: Answers, of = form) =>
  currentPart(partWith(role, answers, of), role)?.data ?? {};
const asked = (role: string, id: string, answers: Answers, of = form) =>
  visibleFields(of.definition, role, dataOf(role, answers, of)).some((f) => f.id === id);
const childrenAsked = (more: Answers, of = form) => asked('person', 'kinder', person(more), of);
const shownTo = (role: string, answers: Answers, of = form) =>
  fillingHints(partWith(role, answers, of), of.definition, role).map((h) => h.id);
const shown = (answers: Answers, of = form) => shownTo('arbeitgeber', answers, of);
const fieldOf = (id: string) => {
  const field = fieldsById(form.definition).get(id);
  if (field === undefined) throw new Error(id);
  return field;
};

describe('children are asked for where contributions to the Pflegeversicherung may fall due', () => {
  it.each<[string, Answers, boolean, boolean]>([
    // [case, answers, asked in 1.3.0, asked in 1.4.0]
    ['Stelle, gesetzlich', {}, true, true],
    ['Stelle, zurzeit nicht versichert', { krankenversicherung: 'keine' }, false, true],
    ['Stelle, im Ausland versichert', { krankenversicherung: 'anderweitig' }, false, true],
    [
      'Beamter mit Beihilfe und Heilfürsorge',
      { krankenversicherung: 'anderweitig', status: 'beamter', beamtBeihilfe: true },
      false,
      false,
    ],
    ['Stelle, privat', { krankenversicherung: 'privat' }, false, false],
    ['Minijob', { artLautVereinbarung: 'minijob' }, true, false],
    [
      'Minijob neben einer anderen Beschäftigung',
      { artLautVereinbarung: 'minijob', weitereBeschaeftigung: true },
      true,
      true,
    ],
    ['Aushilfe', { artLautVereinbarung: 'aushilfe', status: 'haushalt' }, true, false],
    // Without a main job it may be berufsmäßig (audit 2026-12-25).
    ['Aushilfe ohne andere Beschäftigung', { artLautVereinbarung: 'aushilfe' }, true, true],
    [
      'Aushilfe neben einer Stelle',
      { artLautVereinbarung: 'aushilfe', weitereBeschaeftigung: true },
      true,
      false,
    ],
    [
      'Aushilfe, arbeitslos gemeldet',
      { artLautVereinbarung: 'aushilfe', status: 'arbeitslos', leistungArbeitslos: 'keine' },
      true,
      true,
    ],
    [
      'Aushilfe in der Elternzeit',
      { artLautVereinbarung: 'aushilfe', elternzeitAnderswo: true },
      true,
      true,
    ],
    [
      'Aushilfe zwischen Schule und Ausbildung',
      { artLautVereinbarung: 'aushilfe', status: 'schulende', planNachSchule: 'ausbildung' },
      true,
      true,
    ],
    [
      'Aushilfe zwischen Schule und Studium',
      { artLautVereinbarung: 'aushilfe', status: 'schulende', planNachSchule: 'studium' },
      true,
      false,
    ],
    ['Art noch unbekannt', { artLautVereinbarung: 'unbekannt' }, true, true],
  ])('%s', (_case, answers, was, now) => {
    expect(childrenAsked(answers, before)).toBe(was);
    expect(childrenAsked(answers)).toBe(now);
  });

  it('names the open question to the Kanzlei where the job turns out to be insured', () => {
    const inMinijob = person({ artLautVereinbarung: 'minijob' });
    const helper = person({ artLautVereinbarung: 'aushilfe' });
    // The employer names another kind, or the pay or the time limits are exceeded.
    expect(hints(inMinijob, employer())).toContain('kinderNichtGefragt');
    expect(hints(inMinijob, minijob({ agMonatsentgelt: '900.00' }))).toContain(
      'kinderNichtGefragtMinijob',
    );
    expect(hints(helper, shortTerm())).toContain('kinderNichtGefragtAushilfe');
    const all = (p: Answers, a: Answers) =>
      hints(p, a).filter((id) => id.startsWith('kinderNichtGefragt'));
    expect(all(inMinijob, minijob())).toEqual([]);
    const short = shortTerm({
      agKurzfristigBis: '2026-03-31',
      agBefristetBis: '2026-03-31',
      agKurzfristigArbeitstage: '18',
    });
    expect(all(helper, short)).toEqual([]);
    expect(all(person({ kinder: false }), employer())).toEqual([]);
  });

  it('asks the Kanzlei for the children of a privately insured person who becomes insured', () => {
    const privat = person({ krankenversicherung: 'privat' });
    const note = /Elterneigenschaft und Zahl der Kinder unter 25/;
    const now = assess(privat, employer(), form).bgr;
    expect(now?.value).toBe('1111');
    expect(JSON.stringify(now)).toMatch(note);
    expect(JSON.stringify(assess(privat, employer(), before).bgr)).not.toMatch(note);
  });
});

describe('the health insurer of a person who becomes insured with the job (§ 175 Abs. 3 SGB V)', () => {
  it.each<[string, Answers, boolean]>([
    ['zurzeit nicht versichert', { krankenversicherung: 'keine' }, true],
    ['im Ausland versichert', { krankenversicherung: 'anderweitig' }, true],
    [
      'Beamter mit Beihilfe oder Heilfürsorge',
      { krankenversicherung: 'anderweitig', status: 'beamter', beamtBeihilfe: true },
      false,
    ],
    ['Minijob', { krankenversicherung: 'keine', artLautVereinbarung: 'minijob' }, false],
    ['Aushilfe', { krankenversicherung: 'anderweitig', artLautVereinbarung: 'aushilfe' }, false],
    ['gesetzlich', {}, false],
    ['privat', { krankenversicherung: 'privat' }, false],
  ])('%s', (_case, answers, now) => {
    expect(asked('person', 'gewaehlteKrankenkasse', person(answers), before)).toBe(false);
    expect(asked('person', 'gewaehlteKrankenkasse', person(answers))).toBe(now);
  });

  it('is voluntary, offers the list and says what happens without an answer', () => {
    const answers = person({ krankenversicherung: 'keine' });
    expect(missingRequired(form.definition, 'person', dataOf('person', answers))).not.toContain(
      'gewaehlteKrankenkasse',
    );
    expect(fieldOf('gewaehlteKrankenkasse').suggestionsFrom).toBe('gkvKrankenkassen202610');
    expect(fieldOf('gewaehlteKrankenkasse').help).toMatch(/zuletzt versichert.*Arbeitgeber/);
  });

  // Audit 2026-12-25: the RV and AV contributions go to the last Krankenkasse (§ 28i SGB IV).
  it.each(['anderweitig', 'keine', 'privat'])(
    'asks for the last one with Beihilfe or Heilfürsorge: %s',
    (krankenversicherung) => {
      const answers = person({ status: 'beamter', beamtBeihilfe: true, krankenversicherung });
      expect(asked('person', 'pkvLetzteKrankenkasse', answers)).toBe(true);
      const kein = { ...answers, artLautVereinbarung: 'minijob' };
      expect(asked('person', 'pkvLetzteKrankenkasse', kein)).toBe(false);
    },
  );

  it('asks for only one of the two', () => {
    const answers = person({ krankenversicherung: 'anderweitig' });
    expect(asked('person', 'pkvLetzteKrankenkasse', answers)).toBe(false);
  });
});

describe('the kind of flat-rate wage tax (§ 40a EStG)', () => {
  const helper = (more: Answers = {}) =>
    shortTerm({
      agKurzfristigBis: '2026-04-30',
      agBefristetBis: '2026-04-30',
      agKurzfristigArbeitstage: '62',
      ...more,
    });
  it.each<[string, Answers, string[]]>([
    ['25 % im Minijob', minijob({ agBesteuerung: 'pauschal25' }), ['pauschalsteuerArt']],
    ['2 % bei der Aushilfe', helper({ agBesteuerung: 'pauschal2' }), ['pauschalsteuerArt']],
    ['20 % bei der Aushilfe', helper({ agBesteuerung: 'pauschal20' }), ['pauschalsteuerArt']],
    [
      '25 % bei 62 Arbeitstagen',
      helper({ agBesteuerung: 'pauschal25' }),
      ['pauschalsteuerArbeitstage'],
    ],
    [
      '25 % bei 19 Arbeitstagen',
      helper({ agBesteuerung: 'pauschal25', agKurzfristigArbeitstage: '19' }),
      ['pauschalsteuerArbeitstage'],
    ],
    [
      '25 % bei 18 Arbeitstagen',
      helper({ agBesteuerung: 'pauschal25', agKurzfristigArbeitstage: '18' }),
      [],
    ],
    [
      '25 % bei 19,01 € je Stunde',
      helper({
        agBesteuerung: 'pauschal25',
        agKurzfristigArbeitstage: '18',
        agEntgeltArt: 'stundenlohn',
        agStundenlohn: '19.01',
      }),
      ['pauschalsteuerStundenlohn'],
    ],
    [
      '25 % bei 19,00 € je Stunde',
      helper({
        agBesteuerung: 'pauschal25',
        agKurzfristigArbeitstage: '18',
        agEntgeltArt: 'stundenlohn',
        agStundenlohn: '19.00',
      }),
      [],
    ],
    [
      '5 % ohne Landwirtschaft',
      helper({ agBesteuerung: 'pauschal5', agLandwirtschaft: false }),
      ['pauschalsteuerLandwirtschaft'],
    ],
    [
      '5 % in der Landwirtschaft',
      helper({ agBesteuerung: 'pauschal5', agLandwirtschaft: true }),
      [],
    ],
    ['2 % im Minijob', minijob({ agBesteuerung: 'pauschal2' }), []],
    ['ELStAM bei 62 Arbeitstagen', helper({ agBesteuerung: 'elstam' }), []],
  ])('%s', (_case, answers, expected) => {
    const flat = (ids: string[]) => ids.filter((id) => id.startsWith('pauschalsteuer'));
    expect(flat(shown(answers, before))).toEqual([]);
    // Shown to the employer while filling in, and to the Kanzlei.
    expect(flat(shown(answers))).toEqual(expected);
    expect(flat(hints(person(), answers))).toEqual(expected);
  });

  it('names the limits in the help and the missing tax data in every hint', () => {
    expect(fieldOf('agBesteuerung').help).toMatch(/18 zusammenhängende/);
    expect(fieldOf('agBesteuerung').help).toMatch(/19 € je Stunde/);
    const flat = (form.definition.checkHints ?? []).filter((h) =>
      h.id.startsWith('pauschalsteuer'),
    );
    expect(flat).toHaveLength(11);
    for (const hint of flat) expect(hint.message).toMatch(/Steuerklasse und Kirchensteuer/);
  });
});

describe('the Grad der Behinderung fits the status (§ 2 Abs. 2, 3, § 151 Abs. 4 SGB IX)', () => {
  const trainee = (more: Answers) => training({ agSchwerbehinderung: 'gleichgestellt', ...more });
  it.each<[string, Answers, string[]]>([
    [
      'schwerbehindert, 20',
      employer({ agSchwerbehinderung: 'schwerbehindert', agGdb: '20' }),
      ['gdbUnter50'],
    ],
    ['schwerbehindert, 50', employer({ agSchwerbehinderung: 'schwerbehindert', agGdb: '50' }), []],
    [
      'gleichgestellt, 20',
      employer({ agSchwerbehinderung: 'gleichgestellt', agGdb: '20' }),
      ['gdbGleichgestelltUnter30'],
    ],
    ['gleichgestellt, 30', employer({ agSchwerbehinderung: 'gleichgestellt', agGdb: '30' }), []],
    ['gleichgestellt, 40', employer({ agSchwerbehinderung: 'gleichgestellt', agGdb: '40' }), []],
    [
      'gleichgestellt, 50',
      employer({ agSchwerbehinderung: 'gleichgestellt', agGdb: '50' }),
      ['gdbGleichgestelltAb50'],
    ],
    ['gleichgestellt in der Ausbildung, 20', trainee({ agGdb: '20' }), []],
    ['gleichgestellt in der Ausbildung, 80', trainee({ agGdb: '80' }), ['gdbGleichgestelltAb50']],
    ['gleichgestellt in der Ausbildung, ohne Grad', trainee({}), []],
  ])('%s', (_case, answers, expected) => {
    const gdb = (ids: string[]) => ids.filter((id) => id.startsWith('gdb'));
    expect(gdb(shown(answers, before))).toEqual([]);
    expect(gdb(shown(answers))).toEqual(expected);
    expect(gdb(hints(person(), answers))).toEqual(expected);
  });

  it('needs no degree for a trainee: none has to be established', () => {
    const missing = (answers: Answers, of = form) =>
      missingRequired(of.definition, 'arbeitgeber', dataOf('arbeitgeber', answers, of)).includes(
        'agGdb',
      );
    expect(missing(trainee({}), before)).toBe(true);
    expect(missing(trainee({}))).toBe(false);
    expect(missing(training({ agSchwerbehinderung: 'schwerbehindert' }))).toBe(true);
    expect(missing(employer({ agSchwerbehinderung: 'gleichgestellt' }))).toBe(true);
  });
});

describe('several pensions at once', () => {
  const pension = (rentenart: string, more: Answers = {}) =>
    person({
      geburtsdatum: '1955-05-17',
      status: 'ruhestand',
      bezugRente: true,
      rentenart,
      ...more,
    });

  it('ranks the own pension before the one of a surviving spouse', () => {
    expect(fieldOf('rentenart').help).toMatch(
      /eigene Rente aus der deutschen Rentenversicherung.*Hinterbliebenenrente.*nur, wenn Sie keine eigene/,
    );
  });

  it.each<[string, Answers, boolean]>([
    ['nach der Regelaltersgrenze', pension('hinterbliebene', { rvNieVersichert: 'nein' }), true],
    ['davor', pension('hinterbliebene', { geburtsdatum: '1975-05-17' }), true],
    ['Waisenrente', pension('hinterbliebene', { geburtsdatum: '2003-05-17' }), false],
    ['eigene Altersrente', pension('altersvoll'), false],
  ])('asks the Kanzlei for an own pension next to it: %s', (_case, answers, expected) => {
    expect(hints(answers, employer()).includes('hinterbliebeneEigeneRente')).toBe(expected);
    expect(hints(answers, employer(), before)).not.toContain('hinterbliebeneEigeneRente');
  });
});

describe('a Werkstudent job or an internship at the pay of a Minijob', () => {
  const working = student({ artLautVereinbarung: 'werkstudent', rvBefreiungWunsch: 'ja' });
  const intern = student({
    artLautVereinbarung: 'praktikum',
    praktikumArt: 'freiwillig',
    rvBefreiungWunsch: 'ja',
  });

  it('asks the person for the exemption, not in a prescribed internship', () => {
    const wish = (answers: Answers, of = form) => asked('person', 'rvBefreiungWunsch', answers, of);
    expect(wish(working, before)).toBe(false);
    expect(wish(working)).toBe(true);
    expect(wish(intern)).toBe(true);
    expect(wish({ ...intern, praktikumArt: 'pflicht' })).toBe(false);
    expect(wish(student({ artLautVereinbarung: 'festeStelle' }))).toBe(false);
    expect(fieldOf('rvBefreiungWunsch').help).toMatch(/Werkstudententätigkeit.*Praktikum.*603 €/);
  });

  it('proposes the exemption that was asked for', () => {
    const job = werkstudent({ agMonatsentgelt: '500.00' });
    expect(proposals(working, job, before)).toBe('109 · 6100');
    expect(proposals(working, job)).toBe('109 · 6500');
    expect(proposals({ ...working, rvBefreiungWunsch: 'nein' }, job)).toBe('109 · 6100');
    // Above the limit the wish changes nothing.
    expect(proposals(working, werkstudent())).toBe(
      proposals({ ...working, rvBefreiungWunsch: 'nein' }, werkstudent()),
    );
  });

  it.each<[string, Answers, boolean]>([
    ['Werkstudent, 500 €', werkstudent({ agMonatsentgelt: '500.00' }), true],
    ['Werkstudent, 633 €', werkstudent({ agMonatsentgelt: '633.00' }), true],
    ['Werkstudent, 633,01 €', werkstudent({ agMonatsentgelt: '633.01' }), false],
    [
      'Werkstudent, Stundenlohn, 900 € erwartet',
      werkstudent({
        agEntgeltArt: 'stundenlohn',
        agStundenlohn: '15.00',
        agMonatsentgelt: null,
        agErwartetMonat: '900.00',
      }),
      false,
    ],
    ['freiwilliges Praktikum, 500 €', praktikum({ agMonatsentgelt: '500.00' }), true],
    [
      'Pflichtpraktikum, 500 €',
      praktikum({ agMonatsentgelt: '500.00', agPraktikumArt: 'pflichtStudium' }),
      false,
    ],
    ['Stelle, 500 €', employer({ agMonatsentgelt: '500.00' }), false],
    ['Minijob', minijob(), true],
  ])('asks the employer for the wage tax and its tax number: %s', (_case, answers, expected) => {
    expect(asked('arbeitgeber', 'agBesteuerung', answers)).toBe(expected);
    const missing = missingRequired(form.definition, 'arbeitgeber', dataOf('arbeitgeber', answers));
    expect(missing.includes('agSteuernummer')).toBe(expected);
  });

  it('reminds of the other Minijobs only where the job can be one', () => {
    const more = {
      ...working,
      weitereBeschaeftigung: true,
      weitereJobs: [
        {
          rowId: 'r1',
          jobArbeitgeber: 'Betrieb 1',
          jobArt: 'minijob',
          jobSeit: '2025-01-01',
          jobEntgeltMonat: '100.00',
        },
      ],
    };
    const reminded = (job: Answers) => hints(more, job).includes('minijobBefreiungEinheitlich');
    expect(reminded(werkstudent({ agMonatsentgelt: '500.00' }))).toBe(true);
    expect(reminded(werkstudent())).toBe(false);
  });
});

describe('two ends of one job that contradict each other', () => {
  const short = (bis: string) =>
    shortTerm({
      agKurzfristigBis: '2026-04-30',
      agKurzfristigArbeitstage: '40',
      agBefristetBis: bis,
    });
  const internship = (bis: string) =>
    praktikum({ agPraktikumBis: '2026-04-30', agBefristet: true, agBefristetBis: bis });
  it.each<[string, Answers, string[]]>([
    ['Aushilfe, gleiches Ende', short('2026-04-30'), []],
    ['Aushilfe, Vertrag länger', short('2026-12-31'), ['befristungLaengerAlsAushilfe']],
    ['Praktikum, gleiches Ende', internship('2026-04-30'), []],
    ['Praktikum, Vertrag länger', internship('2026-12-31'), ['befristungLaengerAlsPraktikum']],
  ])('%s', (_case, answers, expected) => {
    const longer = (ids: string[]) => ids.filter((id) => id.startsWith('befristungLaenger'));
    // Shown to the employer while filling in, and to the Kanzlei.
    expect(longer(shown(answers))).toEqual(expected);
    expect(longer(hints(person(), answers))).toEqual(expected);
  });
});

describe('answers that cannot be right are refused, unclear ones explained', () => {
  it('says how to enter a birth name with its prefix', () => {
    expect(fieldOf('geburtsname').help).toMatch(/mit Vorsatzwort.*„von der Heide“/);
  });

  it('takes only a factor below 1 with up to three decimals (§ 39f EStG)', () => {
    const factor = fieldOf('faktor');
    expect(normalizeFieldValue(factor, '0.912')).toMatchObject({ ok: true, value: '0,912' });
    for (const raw of ['912', 'abc', '1,2']) {
      expect(normalizeFieldValue(factor, raw)).toEqual({ ok: false, issue: 'steuerfaktor.format' });
    }
  });

  it('takes „Nichts davon“ about the children only alone', () => {
    const field = fieldOf('kinderSonderfaelle');
    expect(normalizeFieldValue(field, ['stiefkind', 'keines'])).toMatchObject({
      ok: false,
      issue: 'choice.exclusive',
    });
    expect(normalizeFieldValue(field, ['keines'])).toMatchObject({ ok: true });
  });
});

// Audit 2026-12-24: the help told a person without a number to skip a question that blocked signing.
describe('a person who has no Steuer-Identifikationsnummer yet (§ 39c Abs. 1, § 39e Abs. 8 EStG)', () => {
  const missing = (answers: Answers) =>
    missingRequired(form.definition, 'person', dataOf('person', answers));

  it('asks for the number only after „Ja“, which is preselected', () => {
    expect(dataOf('person', person()).steuerIdVorhanden).toBe(true);
    expect(missing(person())).toContain('steuerId');
    expect(missing(person({ steuerId: '86095742719' }))).not.toContain('steuerId');
    const without = person({ steuerIdVorhanden: false });
    expect(asked('person', 'steuerId', without)).toBe(false);
    expect(missing(without)).not.toContain('steuerId');
    expect(missing(without)).not.toContain('steuerIdVorhanden');
  });

  it('tells the Kanzlei that the number is still to come', () => {
    expect(hints(person({ steuerIdVorhanden: false }), employer())).toContain('steuerIdFehlt');
    expect(hints(person({ steuerId: '86095742719' }), employer())).not.toContain('steuerIdFehlt');
  });

  it('no longer sends the person to a button that leads nowhere', () => {
    expect(fieldOf('steuerId').help).not.toContain('Vorerst überspringen');
    expect(fieldOf('steuerIdVorhanden').help).toMatch(/drei Monate[^.]*vorläufige Steuerklasse/);
  });
});

// Audit 2026-12-24: the IBAN was required, the only other answer an agreed payment in cash.
describe('a person without an account yet, or with one without an IBAN', () => {
  const paid = (zahlungsweg: string) => person({ zahlungsweg });
  const missing = (answers: Answers) =>
    missingRequired(form.definition, 'person', dataOf('person', answers));

  it('can finish without claiming a payment in cash', () => {
    expect(missing(paid('ueberweisung'))).toEqual(
      expect.arrayContaining(['iban', 'kontoinhaberSelbst']),
    );
    for (const id of ['zahlungsweg', 'iban', 'kontoinhaberSelbst']) {
      expect(missing(paid('ueberweisungNachreichen'))).not.toContain(id);
    }
    expect(asked('person', 'iban', paid('ueberweisungNachreichen'))).toBe(false);
  });

  it('tells the Kanzlei that the account is still to come', () => {
    expect(hints(paid('ueberweisungNachreichen'), employer())).toContain('bankverbindungFehlt');
    expect(hints(paid('ueberweisung'), employer())).not.toContain('bankverbindungFehlt');
    expect(hints(paid('bar'), employer())).not.toContain('bankverbindungFehlt');
  });
});

describe('texts that no longer contradict the questions', () => {
  const notice = (of = form) =>
    of.definition.infoBlocks.find((block) => block.id === 'datenschutz')?.text ?? '';

  it('names the tax data about children, the church and a pension in the privacy notice', () => {
    expect(notice(before)).toContain(
      'Kindern verarbeitet er nur für den Beitrag zur Pflegeversicherung.',
    );
    expect(notice()).not.toContain(
      'Kindern verarbeitet er nur für den Beitrag zur Pflegeversicherung.',
    );
    expect(notice()).toMatch(/Kinderfreibeträge/);
    expect(notice()).toMatch(/Kirche oder Religionsgemeinschaft[^.]*Kirchensteuer/);
    expect(notice()).toMatch(/Rente wegen Erwerbsminderung/);
  });

  it('lets the employer name a company car without its details', () => {
    const table = fieldOf('agSachbezuege');
    expect(table.help).not.toContain('Dienstwagen tragen Sie hier nicht ein');
    expect(table.help).toMatch(/Dienstwagen[^.]*nur die Art/);
    const kinds = table.columns?.find((c) => c.id === 'sbArt')?.options ?? [];
    expect(kinds.find((o) => o.id === 'dienstwagen')?.label).toMatch(/eigener Fragebogen/);
  });

  it('leaves out in an Inklusionsbetrieb only who comes from a recognised Werkstatt (127)', () => {
    const workshop = /im Anschluss an eine Beschäftigung in einer anerkannten Werkstatt/;
    const field = fieldOf('agEinrichtungTeilnehmer');
    expect(field.question).toMatch(workshop);
    expect(field.help).toMatch(/Andere behinderte Beschäftigte eines Inklusionsbetriebs.*„Nein“/);
    const exclusion = form.definition.exclusions?.find((e) => e.id === 'einrichtung');
    expect(exclusion?.message).toMatch(workshop);
    const firm = employer({ agBetriebsart: 'inklusionsbetrieb', agEinrichtungTeilnehmer: false });
    expect(proposals(person(), firm)).toBe('101 · 1111');
  });

  it('frees the hours over 20 of a student only at the edges of the day and for 26 weeks', () => {
    const help = fieldOf('agVorlesungszeitStunden').help;
    expect(help).not.toContain('überwiegend');
    expect(help).toMatch(/Stunden über 20 hinaus.*26 Wochen/);
  });

  // Audit 2026-12-24: a working pensioner chose „Arbeitnehmer“ and was never asked about the pension.
  // Since 2026-12-25 (Tobias) everyone is, so nobody is sent to „im Ruhestand“ any more.
  it.each(['arbeitnehmer', 'ruhestand'])('takes a Pension with the status „%s“', (status) => {
    expect(fieldOf('status').help).not.toMatch(/„im Ruhestand“/);
    const pensioner = person({
      geburtsdatum: '1965-05-17',
      status,
      bezugPension: true,
      pensionArt: 'alter',
      beamtBeihilfe: true,
      krankenversicherung: 'privat',
    });
    expect(proposals(pensioner, employer())).toMatch(/^119 · 031/);
  });

  it('says which pensions do not count: the list has no answer for them', () => {
    expect(fieldOf('bezugRente').help).toContain('Betriebsrente');
    expect(fieldOf('bezugRente').help).toContain('antworten Sie mit „Nein“');
  });

  it('says how to enter a training or an internship without pay', () => {
    expect(fieldOf('agEntgeltArt').help).toContain('„festes Monatsentgelt“ und geben 0 € an');
    const hint = form.definition.checkHints?.find((h) => h.id === 'entgeltOhneVorruhestand');
    expect(hint?.message).toContain('„festes Monatsentgelt“ mit 0 €');
    const unpaid = praktikum({ agPraktikumArt: 'pflichtVorNach', agMonatsentgelt: '0.00' });
    expect(hints(person({ artLautVereinbarung: 'praktikum' }), unpaid)).not.toContain(
      'entgeltOhneVorruhestand',
    );
  });

  it('names the source of the outlook on further employment; no draft carries a working note', () => {
    expect(fieldOf('agBefristungAussicht').because).toContain('§ 312 SGB III');
    const drafts = definitionFiles(DRAFTS_DIR);
    expect(drafts.length).toBeGreaterThan(0);
    for (const { path } of drafts) {
      expect(JSON.stringify(readJson(path)), path).not.toMatch(
        /(?:noch|Fundstelle) (?:zu|nicht) (?:prüfen|geprüft|verifiziert)|TODO|FIXME/,
      );
    }
  });
});

// Audit 2026-12-24: only the self-employed were asked about a farm, so an employee with a farm on the
// side got 101 without a check instead of the special case 113 (DEÜV Anlage 2).
describe('a farm run on the side (Personengruppen 113, 114)', () => {
  const FARM = 'nebenerwerbslandwirt';
  const farmer = (more: Answers = {}) => person({ selbstLandwirtschaft: true, ...more });

  it.each<[string, Answers]>([
    ['arbeitnehmer', {}],
    ['beamter', { beamtBeihilfe: true, krankenversicherung: 'privat' }],
    ['ruhestand', { bezugPension: false, felegBezug: false }],
    ['haushalt', {}],
    ['arbeitslos', { leistungArbeitslos: 'keine' }],
    ['sonstiges', { situationSonstiges: 'Sabbatjahr' }],
    ['student', { studienArt: 'vollzeit', urlaubssemester: false, fachsemester: '5' }],
  ])('is asked for and excluded with the status %s', (status, more) => {
    expect(asked('person', 'selbstLandwirtschaft', person({ status, ...more }))).toBe(true);
    // Preselected „Nein“ like the pension: nobody has to answer it.
    expect(dataOf('person', { status, ...more }).selbstLandwirtschaft).toBe(false);
    expect(exclusions(farmer({ status, ...more }), employer())).toEqual([FARM]);
    expect(
      exclusions(person({ status, ...more, selbstLandwirtschaft: false }), employer()),
    ).toEqual([]);
  });

  it('leaves the self-employed excluded whatever the kind of employment', () => {
    expect(exclusions(farmer({ status: 'selbstaendig' }), {})).toEqual([FARM]);
    expect(exclusions(farmer({ status: 'selbstaendig' }), minijob())).toEqual([FARM]);
  });

  it('does not stop a Minijob or an Aushilfe (109, 110), but names the case to the Kanzlei', () => {
    const helper = shortTerm({
      agKurzfristigBis: '2026-03-31',
      agBefristetBis: '2026-03-31',
      agKurzfristigArbeitstage: '18',
    });
    for (const [job, group] of [
      [minijob(), '109'],
      [helper, '110'],
    ] as const) {
      expect(exclusions(farmer(), job)).toEqual([]);
      expect(proposals(farmer(), job)).toMatch(new RegExp(`^${group} `));
      expect(hints(farmer(), job)).toContain('nebenerwerbslandwirtMoeglich');
      expect(hints(person({ selbstLandwirtschaft: false }), job)).not.toContain(
        'nebenerwerbslandwirtMoeglich',
      );
    }
  });

  it('waits for the kind of employment and does not hold in a job in agriculture', () => {
    expect(exclusions(farmer(), {})).toEqual([]);
    expect(exclusions(farmer(), employer({ agLandwirtschaft: true }))).toEqual([]);
    expect(exclusions(farmer(), employer({ agLandwirtschaft: false }))).toEqual([FARM]);
  });
});

// Audit 2026-12-24: § 6 Abs. 1 Nr. 2, Abs. 3 SGB V treats them like civil servants.
describe('judges and soldiers (Berufssoldat, Soldat auf Zeit)', () => {
  const labelOf = (id: string, option: string) =>
    fieldOf(id).options?.find((o) => o.id === option)?.label;

  it('find their status next to the civil servants, not under „Wehrdienst“', () => {
    expect(labelOf('status', 'beamter')).toMatch(/Beamt.*Richter.*Soldat/);
    expect(fieldOf('status').help).toMatch(
      /auf Zeit[^.]*nicht „Freiwilligendienst oder Wehrdienst“/,
    );
    expect(fieldOf('beamtBeihilfe').help).toMatch(/Richter.*Soldat/);
    expect(fieldOf('bezugPension').question).toMatch(/Richter.*Berufssoldat/);
  });

  it('are free in the KV of another job with Heilfürsorge', () => {
    const soldier = person({
      status: 'beamter',
      beamtBeihilfe: true,
      krankenversicherung: 'anderweitig',
    });
    const job = employer({ agMonatsentgelt: '800.00' });
    expect(proposals(soldier, job)).toBe('101 · 0110');
    expect(JSON.stringify(assess(soldier, job, form).bgr)).toMatch(
      /Richter.*Soldaten.*Heilfürsorge/,
    );
  });
});

// Audit 2026-12-24: § 55 Abs. 4 SGB XI leaves out children who were already grown up.
describe('step and adopted children', () => {
  it('count only within the age limits: said to the person and to the Kanzlei', () => {
    const help = fieldOf('kinder').help ?? '';
    expect(help).toMatch(/Stief- und Adoptivkinder zählen nur/);
    expect(help).toMatch(/unter 18.*unter 23.*unter 25.*Behinderung/);
    expect(help).toMatch(/Stiefkind.*Haushalt/);
    const hint = form.definition.checkHints?.find((h) => h.id === 'kinderNachweise');
    expect(hint?.message).toMatch(/Stief- und Adoptivkinder.*Altersgrenzen.*Haushalt/);
    expect(hint?.source).toContain('§ 55 Abs. 4 SGB XI');
  });
});

// Audit 2026-12-24: the TzBfG speaks of employment contracts; a training ends by law (§ 21 BBiG).
describe('reason and written form of a fixed term', () => {
  const FIXED = {
    agBefristet: true,
    agBefristungsart: 'kalender',
    agBefristetBis: '2029-02-28',
    agBefristungsgrund: 'ohneSachgrund',
    agBefristungSchriftlich: 'ja',
    agBefristungSchriftlichAm: '2026-03-02',
  };
  const REASON = ['agBefristungsgrund', 'agBefristungSchriftlich', 'agBefristungSchriftlichAm'];
  const askedOf = (job: Answers, of = form) =>
    REASON.filter((id) => asked('arbeitgeber', id, job, of));
  const about = (job: Answers, of = form) =>
    hints(person(), job, of).filter((id) => id.startsWith('befristungN'));

  it.each(['ausbildung', 'dualesStudium', 'freiwilligendienst'])('are not asked: %s', (kind) => {
    const late = employer({ ...FIXED, agBeschaeftigungsart: kind });
    const open = employer({
      ...FIXED,
      agBeschaeftigungsart: kind,
      agBefristungSchriftlich: 'nein',
    });
    expect(askedOf(late, before)).toEqual(REASON);
    expect(about(late, before)).toEqual(['befristungNachBeginn']);
    expect(askedOf(late)).toEqual([]);
    expect(about(late)).toEqual([]);
    expect(about(open)).toEqual([]);
    // The end stays: the Tätigkeitsschlüssel and the payroll read it.
    expect(asked('arbeitgeber', 'agBefristetBis', late)).toBe(true);
  });

  // Audit 2026-12-25: a prescribed internship is no employment contract either (§ 26 BBiG).
  it.each(['pflichtStudium', 'pflichtVorNach'])('are not asked: internship %s', (kind) => {
    const job = praktikum({ ...FIXED, agPraktikumArt: kind, agBefristungSchriftlich: 'nein' });
    expect(askedOf(job, before)).toEqual(REASON.slice(0, 2));
    expect(askedOf(job)).toEqual([]);
    expect(about(job)).toEqual([]);
    expect(asked('arbeitgeber', 'agBefristetBis', job)).toBe(true);
  });

  it('are still asked of a voluntary internship', () => {
    expect(askedOf(praktikum(FIXED))).toEqual(REASON);
  });

  it('are still asked of an employment contract', () => {
    expect(askedOf(employer(FIXED))).toEqual(REASON);
    expect(about(employer(FIXED))).toEqual(['befristungNachBeginn']);
    expect(about(employer({ ...FIXED, agBefristungSchriftlich: 'nein' }))).toEqual([
      'befristungNichtSchriftlich',
    ]);
  });

  it('leave out an earlier training with the same employer (BAG, 7 AZR 375/10)', () => {
    const again = employer({
      ...FIXED,
      agFrueherBeschaeftigt: true,
      agErsteintritt: '2022-09-01',
    });
    expect(hints(person(), again)).toContain('sachgrundlosVorbeschaeftigung');
    const hint = form.definition.checkHints?.find((h) => h.id === 'sachgrundlosVorbeschaeftigung');
    expect(hint?.message).toMatch(/Berufsausbildung beim selben Arbeitgeber zählt nicht/);
    expect(hint?.source).toContain('7 AZR 375/10');
    expect(fieldOf('agErsteintritt').because).toMatch(/Berufsausbildung/);
  });
});

// Audit 2026-12-24: neither the Aktivrente nor the change from 120 to 119 concerns a Minijob.
describe('the Regelaltersgrenze soon after the start', () => {
  const messageOf = (id: string) => form.definition.checkHints?.find((h) => h.id === id)?.message;

  it('is told apart for Minijobs and short-term jobs', () => {
    const job = minijob({ agBeschaeftigungsbeginn: '2026-06-01' });
    const soon = person({ geburtsdatum: '1960-02-17' });
    expect(proposals(soon, job)).toBe('109 · 6100');
    expect(hints(soon, job)).toEqual(
      expect.arrayContaining(['regelaltersgrenzeBald', 'regelaltersgrenzeImMonat']),
    );
    expect(messageOf('regelaltersgrenzeBald')).toMatch(
      /beides betrifft Minijobs und kurzfristige Beschäftigungen nicht/,
    );
    expect(messageOf('regelaltersgrenzeImMonat')).toMatch(
      /Minijob \(109\).*5 statt 1.*kurzfristige Beschäftigung \(110\) bleibt unverändert/,
    );
  });
});

// Audit 2026-12-24: the person enters the name without „von“; the employer was not told to.
describe('the family name in the employer part', () => {
  it('is asked without title and Vorsatzwort, as in the person part', () => {
    const rule = /[Oo]hne Titel wie „Dr\.“ und ohne Vorsatzwort wie „von“/;
    expect(fieldOf('familienname').help).toMatch(rule);
    expect(fieldOf('agFamilienname').help).toMatch(rule);
  });
});

// Audit 2026-12-24: „Rente? Nein“ is preselected, so a pensioner may pass it by.
describe('„im Ruhestand“ with neither a Rente nor a Pension', () => {
  const retired = (more: Answers = {}) =>
    person({ geburtsdatum: '1955-05-17', status: 'ruhestand', bezugPension: false, ...more });

  it('is pointed out to the person and to the Kanzlei', () => {
    expect(shownTo('person', retired())).toContain('ruhestandOhneRente');
    expect(hints(retired(), employer())).toContain('ruhestandOhneRente');
  });

  it.each<[string, Answers]>([
    ['a Rente', retired({ bezugRente: true, rentenart: 'altersvoll' })],
    ['a Pension', retired({ bezugPension: true, pensionArt: 'alter' })],
    ['the question about the Pension still open', retired({ bezugPension: null })],
    ['another status', person()],
  ])('is not with %s', (_case, answers) => {
    expect(shownTo('person', answers)).not.toContain('ruhestandOhneRente');
  });
});

// Audit 2026-12-24: the pay of a training in a job that is none was no known pay to any test.
describe('Ausbildungsvergütung in a job that is no training', () => {
  const HINT = 'ausbildungsverguetungOhneAusbildung';
  const uebergang = (a: Answers) => assess(person(), a, form).uebergang;

  it.each(['300.00', '500.00', '1100.00'])('asks for a check: %s €', (amount) => {
    const job = employer(allowance(amount));
    expect(proposals(person(), job)).toBe('101 (p) · 1111');
    expect(assess(person(), job, form).pgr?.reason).toMatch(/102.*109/);
    expect(uebergang(job)).toMatchObject({ value: '?', check: true });
    expect(uebergang(job)?.reason).not.toContain('2.000 €');
  });

  it.each<[string, Answers]>([
    ['insured job', employer(allowance('1100.00'))],
    ['Minijob', minijob(allowance('500.00'))],
    ['Werkstudent', werkstudent(allowance('1100.00'))],
    ['voluntary internship', praktikum(allowance('1100.00'))],
  ])('is pointed out to the employer and to the Kanzlei: %s', (_case, job) => {
    expect(shown(job)).toContain(HINT);
    expect(hints(person(), job)).toContain(HINT);
  });

  it.each<[string, Answers, string]>([
    ['training', training(allowance('1100.00')), '102 · 1111'],
    [
      'prescribed internship',
      praktikum({ agPraktikumArt: 'pflichtVorNach', ...allowance('1100.00') }),
      '105 · 1111',
    ],
  ])('leaves alone a %s', (_case, job, proposed) => {
    expect(shown(job)).not.toContain(HINT);
    expect(proposals(person(), job)).toBe(proposed);
    expect(uebergang(job)).toMatchObject({ value: '0', check: false });
  });

  // 500 € as monthly pay would be a Minijob (109 · 6100), so the key of a student job is open too.
  it.each<[string, Answers, string]>([
    ['Werkstudent', werkstudent(), '106 (p) · 0100'],
    [
      'Werkstudent with 25 hours',
      werkstudent({ agVorlesungszeitStunden: '25.00' }),
      '101 (p) · 1111',
    ],
    ['nur in den Semesterferien', werkstudent({ agNurSemesterferien: true }), '106 (p) · 0100'],
    ['voluntary internship', praktikum(), '106 (p) · 0100'],
    ['the same with 25 hours', praktikum({ agVorlesungszeitStunden: '25.00' }), '101 (p) · 1111'],
  ])('asks for a check in the job of a student: %s', (_case, job, proposed) => {
    const paid = { ...job, agMonatsentgelt: null, ...allowance('500.00') };
    expect(proposals(student(), paid)).toBe(proposed);
    const { pgr } = assess(student(), paid, form);
    expect([pgr?.reason, ...(pgr?.detail ?? [])].join(' ')).toMatch(/102.*109/);
  });

  it('names no amount without any pay either', () => {
    const unpaid = uebergang(employer({ agEntgeltArt: 'keines' }));
    expect(unpaid).toMatchObject({ value: '?', check: true });
    expect(unpaid?.reason).toContain('Das Monatsentgelt ist nicht bekannt');
    expect(unpaid?.reason).not.toContain('2.000 €');
  });
});

// Audit 2026-12-24: § 38b Abs. 1 S. 2 Nr. 1 Buchst. b, Nr. 3 to 5 EStG.
describe('a person living abroad and the wage tax', () => {
  const abroad = (more: Answers = {}) =>
    person({
      anschriftAusland: true,
      anschriftStaat: 'Österreich',
      dienstverhaeltnis: 'erstes',
      steuerklasse: '3',
      ...more,
    });

  it('is a case to clear for the Kanzlei, not decided by the app', () => {
    expect(hints(abroad(), employer())).toContain('wohnsitzAuslandLohnsteuer');
    const hint = form.definition.checkHints?.find((h) => h.id === 'wohnsitzAuslandLohnsteuer');
    expect(hint?.message).toMatch(/klären.*Steuerklasse I[ ,;].*Doppelbesteuerungsabkommen/);
    expect(hint?.source).toContain('§ 38b');
    expect(fieldOf('steuerklasse').help).toMatch(/im Ausland.*Steuerklasse I[ ,;]/);
  });

  it('is none at home or with a flat-rate tax', () => {
    const flat = abroad({ artLautVereinbarung: 'minijob', steuerart: 'pauschal2' });
    expect(hints(flat, minijob())).not.toContain('wohnsitzAuslandLohnsteuer');
    expect(hints(abroad({ anschriftAusland: false }), employer())).not.toContain(
      'wohnsitzAuslandLohnsteuer',
    );
  });
});

// Audit 2026-12-24: what cannot be is refused (docs/rechtliches.md § 10).
describe('an impossible end or number', () => {
  const answer = (job: Answers, id: string, raw: string, of = form) => {
    const result = setValue(partWith('arbeitgeber', job, of), of, 'arbeitgeber', id, raw);
    return result.ok ? 'taken' : result.code;
  };
  const shifts = employer({ agArbeitszeitmodell: 'schicht' });

  it.each<[string, Answers, string, string, string]>([
    ['Vorruhestandsgeld', vorruhestand(), 'agVorruhestandBis', '2025-01-31', '2026-03-01'],
    ['Arbeitstage', shortTerm(), 'agKurzfristigArbeitstage', '0', '1'],
    ['Schichtzyklus', shifts, 'agZyklusWochen', '0', '1'],
  ])('is refused: %s', (_case, job, id, wrong, right) => {
    expect(answer(job, id, wrong, before)).toBe('taken');
    expect(answer(job, id, wrong)).not.toBe('taken');
    expect(answer(job, id, right)).toBe('taken');
  });

  // Audit 2026-12-25: zero hours counted as at most 20 (Werkstudentenregel) or under 15 a week.
  const model = (agArbeitszeitmodell: string) => employer({ agArbeitszeitmodell });
  it.each<[string, Answers, string]>([
    ['agWochenstunden', model('wechselnd'), '1'],
    ['agArbeitstageProWoche', model('wechselnd'), '0,2'],
    ['agArbeitstageZyklus', shifts, '1'],
    ['agStundenZyklus', shifts, '8'],
    ['agMonatsstunden', model('monatsstunden'), '4'],
    ['agJahresstunden', model('jahresarbeitszeit'), '100'],
    ['agArbeitstageJahr', model('jahresarbeitszeit'), '1'],
    ['agAbrufWochenstunden', model('abruf'), '3'],
    ['agAtzVorherStunden', model('altersteilzeit'), '35'],
  ])('no zero as the working time: %s', (id, job, right) => {
    expect(answer(job, id, '0', before)).toBe('taken');
    expect(answer(job, id, '0')).not.toBe('taken');
    expect(answer(job, id, right)).toBe('taken');
  });

  it.each<[string, Answers]>([
    ['agRvBefreiungEingang', employer({ agUnterlagen: ['rvBefreiung'] })],
    ['agRvVerzichtEingang', employer({ agUnterlagen: ['rvVerzicht'] })],
    [
      'agBefristungSchriftlichAm',
      employer({
        agBefristet: true,
        agBefristetBis: '2026-12-31',
        agBefristungSchriftlich: 'ja',
      }),
    ],
  ])('no day in the future for a paper that is there: %s', (id, job) => {
    expect(answer(job, id, '20.02.2062')).not.toBe('taken');
    expect(answer(job, id, '20.02.2026')).toBe('taken');
    expect(answer(job, id, '20.02.26')).toBe('taken');
  });
});

// Audit 2026-12-25.
describe('impossible and missing answers', () => {
  const column = (id: string) => {
    const found = fieldOf('kinderNichtAbrufbar').columns?.find((c) => c.id === id);
    if (found === undefined) throw new Error(id);
    return found;
  };

  it('refuses a birth date of a child in the future or long ago and too many at once', () => {
    const date = column('kindGeburtsdatum');
    expect(normalizeFieldValue(date, '05.01.2062').ok).toBe(false);
    expect(normalizeFieldValue(date, '01.01.1850').ok).toBe(false);
    expect(normalizeFieldValue(date, '05.01.2026').ok).toBe(true);
    const several = column('kindMehrlinge');
    expect(normalizeFieldValue(several, '99').ok).toBe(false);
    expect(normalizeFieldValue(several, '3').ok).toBe(true);
  });

  it('names the longer limits of farms wherever three months or 70 working days stand', () => {
    const texts = [
      ...['artLautVereinbarung', 'agBeschaeftigungsart'].map(
        (id) =>
          fieldOf(id).options?.find((o) => ['aushilfe', 'kurzfristig'].includes(o.id))?.label ?? '',
      ),
      ...[
        'vorbeschJahr',
        'agKurzfristigBis',
        'agKurzfristigArbeitstage',
        'agRahmenvereinbarung',
      ].map((id) => fieldOf(id).because ?? ''),
      ...[
        'kurzfristigVorbeschaeftigung',
        'befristungLaengerAlsAushilfe',
        'befristungLaengerAlsPraktikum',
      ].map((id) => form.definition.checkHints?.find((h) => h.id === id)?.message ?? ''),
    ];
    for (const text of texts) expect(text).toMatch(/15 Wochen oder 90 Arbeitstage/);
  });

  it('offers the A1 for work abroad and for persons insured abroad', () => {
    const offered = (more: Answers) =>
      availableOptions(
        form.definition,
        fieldOf('agUnterlagen'),
        dataOf('arbeitgeber', employer(more)),
        () => undefined,
      ).some((option) => option.id === 'a1');
    expect(offered({ agArbeitsortBundesland: 'ausland' })).toBe(true);
    expect(offered({ agAuslandSvBetrieb: true, agSvAusland: true })).toBe(true);
    expect(offered({ agArbeitsortBundesland: 'BY' })).toBe(false);
  });
});

// Audit 2026-12-25: texts that named the wrong case or left one out.
describe('help, reasons and notices say what the law says', () => {
  it('tells who receives two benefits which one to choose (§ 27 Abs. 5 SGB III)', () => {
    expect(fieldOf('leistungArbeitslos').help).toContain('Erhalten Sie beides');
  });

  it('tells a person without tax data yet what to choose', () => {
    expect(fieldOf('steuerklasse').help).toMatch(/noch keine.*I.*IV/);
    expect(fieldOf('kinderfreibetraege').help).toMatch(/noch nichts eingetragen.* 0 /);
  });

  it('names the minimum contribution in a small Minijob (§ 163 Abs. 8 SGB VI)', () => {
    expect(fieldOf('rvBefreiungWunsch').help).toContain('175 €');
  });

  it('names the schools the Werkstudentenregel covers too', () => {
    expect(fieldOf('schulart').because).toContain('Fachschulen und Berufsfachschulen');
  });

  it('an exemption from the KV follows a raised limit, not a high pay (§ 8 Abs. 1 Nr. 1 SGB V)', () => {
    const help = fieldOf('kvBefreiung').help ?? '';
    expect(help).not.toContain('weil Ihr Verdienst die Grenze überschritten hatte');
    expect(help).toMatch(/Verdienstgrenze erhöht wurde.*Bescheid.*nur Ihr Verdienst.*„Nein“/);
  });

  it('the privacy notice names every body the data are collected for', () => {
    const text = form.definition.infoBlocks.find((block) => block.id === 'datenschutz')?.text ?? '';
    const recipients = /Empfänger sind [^\n]*/.exec(text)?.[0] ?? '';
    expect(recipients).toContain('Versorgungswerk');
    expect(recipients).toContain('Sozialkasse');
  });

  it('tells the employer what to enter for an intern who does not study', () => {
    expect(fieldOf('agVorlesungszeitStunden').help).toMatch(
      /Studiert die Person nicht.*vereinbarten Wochenstunden/,
    );
  });

  it('a fixed term without a Sachgrund may last longer than two years (§ 14 Abs. 2a, 3 TzBfG)', () => {
    const field = fieldOf('agBefristungsgrund');
    expect(field.options?.find((o) => o.id === 'ohneSachgrund')?.label).toContain('in der Regel');
    expect(field.help).toMatch(/Gründung.*vier Jahre.*52.*fünf Jahre.*Tarifvertrag/);
  });

  it('only a prescribed internship during the studies is free; not only high pay is voluntary', () => {
    expect(fieldOf('praktikumArt').because).toMatch(
      /während des Studiums.*Vor- oder Nachpraktikum/,
    );
    expect(fieldOf('agFirmenzahler').because).toMatch(/hauptberuflich Selbständige/);
  });
});

// Audit 2026-12-25, last round.
/** What the Kanzlei reads for one hint; empty while it does not hold. */
const said = (id: string, p: Answers, a: Answers) =>
  checkHints(withBoth(p, a, form), form.definition).find((h) => h.id === id)?.message ?? '';
const twoMonths = (more: Answers = {}) =>
  shortTerm({
    agKurzfristigBis: '2026-04-30',
    agBefristetBis: '2026-04-30',
    agKurzfristigArbeitstage: '40',
    ...more,
  });
const otherJob = (jobArt: string, jobEntgeltMonat: string): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs: [
    {
      rowId: 'r1',
      jobArbeitgeber: 'Bäckerei Muster',
      jobArt,
      jobEntgeltMonat,
      jobStundenWoche: '8.00',
      jobSeit: '2024-01-01',
    },
  ],
});

describe('a flat-rate wage tax and the pension contribution of a Minijob (§ 40a Abs. 2, 2a EStG)', () => {
  const told = (p: Answers, a: Answers) =>
    hints(p, a).filter((id) => id.startsWith('pauschalsteuer'));
  const flat = (rate: string, more: Answers = {}) =>
    minijob({ agBesteuerung: `pauschal${rate}`, ...more });
  const befreit = { versorgungswerk: 'befreit' };
  it.each<[string, Answers, Answers, string[]]>([
    ['20 %, ein Minijob', person(), flat('20'), ['pauschalsteuer20MitRentenbeitrag']],
    [
      '20 %, befreit',
      person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'ja' }),
      flat('20'),
      ['pauschalsteuer20MitRentenbeitrag'],
    ],
    [
      '20 %, Werkstudent bis zur Grenze',
      student(),
      werkstudent({ agMonatsentgelt: '500.00', agBesteuerung: 'pauschal20' }),
      ['pauschalsteuer20MitRentenbeitrag'],
    ],
    [
      '20 %, Werkstudent, drei Monate: kein Minijob',
      student(),
      werkstudent({
        agMonatsentgelt: '500.00',
        agBesteuerung: 'pauschal20',
        agBefristet: true,
        agBefristetBis: '2026-04-30',
      }),
      ['pauschalsteuerKurzfristig'],
    ],
    ['20 %, zwei Minijobs über der Grenze', person(otherJob('minijob', '400.00')), flat('20'), []],
    ['20 %, befreit für das Versorgungswerk', person(befreit), flat('20'), []],
    ['2 %, ein Minijob', person(), flat('2'), []],
    [
      '2 %, erster Minijob neben einer Stelle',
      person(otherJob('svpflichtig', '3000.00')),
      flat('2'),
      [],
    ],
    // The guidelines give the 2 % also where the contribution goes to the Versorgungswerk (I 2.1).
    ['2 %, befreit für das Versorgungswerk', person(befreit), flat('2'), []],
    [
      '2 %, zwei Minijobs über der Grenze',
      person(otherJob('minijob', '400.00')),
      flat('2'),
      ['pauschalsteuerZusammengerechnet'],
    ],
    [
      '2 %, über der Grenze',
      person(),
      flat('2', { agMonatsentgelt: '700.00' }),
      ['pauschalsteuerUeberGrenze'],
    ],
    [
      '20 %, über der Grenze',
      person(),
      flat('20', { agMonatsentgelt: '700.00' }),
      ['pauschalsteuerUeberGrenze'],
    ],
  ])('%s', (_case, p, a, expected) => {
    expect(told(p, a)).toEqual(expected);
  });
});

describe('the semester and the leave at the start of the job, not on the day of filling in', () => {
  it('is what the questions ask', () => {
    expect(fieldOf('urlaubssemester').question).toMatch(/in dem diese Beschäftigung beginnt/);
    expect(fieldOf('elternzeitAnderswo').question).toMatch(/wenn diese Beschäftigung beginnt/);
    expect(fieldOf('ruhendeBeschaeftigung').question).toMatch(/wenn diese Beschäftigung beginnt/);
  });

  it('a parental leave over before the start is named, not called running', () => {
    const until = (elternzeitBis: string) =>
      person({ artLautVereinbarung: 'aushilfe', elternzeitAnderswo: true, elternzeitBis });
    const over = hints(until('2026-02-28'), twoMonths());
    expect(over).toContain('elternzeitVorBeginnBeendet');
    expect(over).not.toContain('kurzfristigElternzeitAnderswo');
    for (const day of ['2026-03-01', '2027-02-28']) {
      const running = hints(until(day), twoMonths());
      expect(running).toContain('kurzfristigElternzeitAnderswo');
      expect(running).not.toContain('elternzeitVorBeginnBeendet');
    }
  });
});

describe('a pensioner in a short-term job (§ 5 Abs. 2, § 172 Abs. 1 S. 2 SGB VI)', () => {
  const pensioner = person({
    geburtsdatum: '1955-05-17',
    status: 'ruhestand',
    bezugRente: true,
    rentenart: 'altersvoll',
    artLautVereinbarung: 'aushilfe',
    rvVerzicht: 'ja',
    vorbeschJahr: false,
  });

  it('hears that waiver and employer contributions do not matter there', () => {
    expect(proposals(pensioner, twoMonths())).toBe('110 · 0000');
    expect(said('verzichtFehlt', pensioner, twoMonths())).toMatch(/kurzfristig.*wirkt.* nicht/);
    expect(said('vollrenteOderPension', pensioner, twoMonths())).toMatch(
      /außer in einer kurzfristigen Beschäftigung/,
    );
    expect(fieldOf('rvVerzicht').help).toMatch(/kurzfristige[nr] Aushilfe/);
  });

  it('and that the Aktivrente does not apply (§ 3 Nr. 21 EStG)', () => {
    expect(hints(pensioner, twoMonths())).toContain('aktivrenteKurzfristig');
    expect(hints(pensioner, twoMonths())).not.toContain('aktivrenteMinijob');
    expect(hints(pensioner, minijob())).not.toContain('aktivrenteKurzfristig');
    expect(fieldOf('aktivrenteMonat').help).toMatch(
      /nicht im Minijob, nicht in einer kurzfristigen/,
    );
  });
});

describe('an old-age pension before the Regelaltersgrenze', () => {
  // § 5 Abs. 4 S. 1 Nr. 1 SGB VI, § 28 Abs. 1 Nr. 1 SGB III: free only after that month.
  it('keeps the full contributions, and the hint names the month from which the freedom begins', () => {
    const early = person({
      geburtsdatum: '1962-05-17',
      status: 'ruhestand',
      bezugRente: true,
      rentenart: 'altersvoll',
    });
    const job = employer({ agMonatsentgelt: '1500.00' });
    expect(proposals(early, job)).toBe('120 · 3111');
    expect(said('vollrenteOderPension', early, job)).toMatch(
      /Altersvollrente beginnt sie .*erst mit dem Monat nach Erreichen der Regelaltersgrenze.*Pension .*in der Rentenversicherung schon vorher/,
    );
  });
});

describe('the Krankenkasse of a person whose Minijob or Aushilfe turns out to be insured', () => {
  const missing = (p: Answers, a: Answers) =>
    hints(p, a).filter((id) => id.startsWith('krankenkasseNichtGefragt'));
  const inMinijob = (more: Answers = {}) =>
    person({ artLautVereinbarung: 'minijob', krankenversicherung: 'privat', ...more });
  const helper = person({
    artLautVereinbarung: 'aushilfe',
    krankenversicherung: 'keine',
    status: 'arbeitslos',
    leistungArbeitslos: 'keine',
  });
  /** Not berufsmäßig: the household is what the person mainly does. */
  const neben: Answers = { artLautVereinbarung: 'aushilfe', status: 'haushalt' };
  it.each<[string, Answers, Answers, string[]]>([
    ['Minijob', inMinijob(), minijob(), []],
    [
      'zwei Minijobs über der Grenze',
      inMinijob(otherJob('minijob', '400.00')),
      minijob(),
      ['krankenkasseNichtGefragtMinijob'],
    ],
    [
      'Minijob über der Grenze',
      inMinijob(),
      minijob({ agMonatsentgelt: '900.00' }),
      ['krankenkasseNichtGefragtMinijob'],
    ],
    ['laut Arbeitgeber eine Stelle', inMinijob(), employer(), ['krankenkasseNichtGefragt']],
    ['berufsmäßige Aushilfe', helper, twoMonths(), ['krankenkasseNichtGefragtBerufsmaessig']],
    ['berufsmäßige Aushilfe bis zur Grenze', helper, twoMonths({ agMonatsentgelt: '500.00' }), []],
    [
      'zu lange Aushilfe',
      person({ ...neben, krankenversicherung: 'privat' }),
      shortTerm(),
      ['krankenkasseNichtGefragtAushilfe'],
    ],
    ['Aushilfe', person({ ...neben, krankenversicherung: 'privat' }), twoMonths(), []],
    [
      'Aushilfe ohne andere Beschäftigung',
      person({ artLautVereinbarung: 'aushilfe', krankenversicherung: 'privat' }),
      twoMonths(),
      ['krankenkasseNichtGefragtBerufsmaessig'],
    ],
    ['gesetzlich versichert', inMinijob({ krankenversicherung: 'gesetzlich' }), employer(), []],
    ['gefragt', person({ krankenversicherung: 'privat' }), employer(), []],
  ])('%s', (_case, p, a, expected) => {
    expect(missing(p, a)).toEqual(expected);
  });
});

describe('hints that read the answer they are about', () => {
  it.each([
    ['5.00', false],
    ['10.00', false],
    ['10.50', true],
    ['20.00', true],
  ])('a Minijob on call with %s hours a week', (agAbrufWochenstunden, expected) => {
    const job = minijob({ agArbeitszeitmodell: 'abruf', agAbrufWochenstunden });
    expect(hints(person(), job).includes('minijobAbruf')).toBe(expected);
  });

  it('a change of an existing job starts no Statusfeststellung (§ 7a Abs. 1 S. 2 SGB IV)', () => {
    const status = (more: Answers) =>
      hints(person(), employer(more)).filter((id) => id.startsWith('statusfeststellung'));
    expect(status({ agBeziehung: 'ehegatte' })).toEqual(['statusfeststellung']);
    expect(status({ agBeziehung: 'ehegatte', agAnlass: 'aenderung' })).toEqual([
      'statusfeststellungAenderung',
    ]);
    expect(status({ agBeziehung: 'keine', agAnlass: 'aenderung' })).toEqual([]);
    expect(fieldOf('agBeziehung').help).toMatch(/Neueinstellung/);
  });
});

// § 14 Abs. 4 TzBfG: the written form comes before the period it covers. With a change of an existing
// job „vor dem ersten Arbeitstag“ is long past, and the day of the change is not the first one.
describe('the written form of a fixed term in an existing employment', () => {
  const changed = (more: Answers = {}) =>
    employer({
      agAnlass: 'aenderung',
      agBeschaeftigungsbeginn: '2026-07-01',
      agErsteintritt: '2025-03-01',
      agBefristet: true,
      agBefristungsart: 'kalender',
      agBefristetBis: '2026-12-31',
      agBefristungsgrund: 'ohneSachgrund',
      agBefristungSchriftlich: 'ja',
      agBefristungSchriftlichAm: '2025-02-20',
      ...more,
    });
  const about = (job: Answers) => hints(person(), job).filter((id) => id.startsWith('befristungN'));

  it('gives no advice that can no longer be followed', () => {
    const open = changed({ agBefristungSchriftlich: 'nein' });
    expect(about(open)).toEqual(['befristungNichtSchriftlichAenderung']);
    expect(said('befristungNichtSchriftlichAenderung', person(), open)).toMatch(
      /Verlängerung .*unbefristet.*klären/,
    );
  });

  it.each([
    ['before the first day', '2025-02-20', []],
    ['on the first day', '2025-03-01', []],
    ['after the first day', '2025-03-10', ['befristungNachErsteintritt']],
    ['an extension after the change', '2026-08-10', ['befristungNachErsteintritt']],
  ])('compares the signature with the first entry: %s', (_case, day, expected) => {
    const job = changed({ agBefristungSchriftlichAm: day });
    expect(about(job)).toEqual(expected);
    if (expected.length > 0) {
      expect(said('befristungNachErsteintritt', person(), job)).toMatch(/Verlängerung/);
    }
  });
});

describe('a person taxed at a flat rate whose job is taxed by Steuerklasse', () => {
  const HINT = 'steuerdatenNichtGefragt';
  const flat = (artLautVereinbarung: string, steuerart: string) =>
    person({ artLautVereinbarung, steuerart });
  it.each<[string, Answers, Answers, boolean]>([
    ['Minijob, laut Arbeitgeber eine Stelle', flat('minijob', 'pauschal2'), employer(), true],
    ['Aushilfe, laut Arbeitgeber eine Stelle', flat('aushilfe', 'pauschal25'), employer(), true],
    [
      'Minijob, laut Arbeitgeber ein bezahltes Praktikum',
      flat('minijob', 'pauschal2'),
      praktikum({ agMonatsentgelt: '1500.00' }),
      true,
    ],
    [
      'Minijob, laut Arbeitgeber nach Lohnsteuermerkmalen',
      flat('minijob', 'pauschal2'),
      minijob({ agBesteuerung: 'elstam' }),
      true,
    ],
    [
      'Minijob auch laut Arbeitgeber',
      flat('minijob', 'pauschal2'),
      minijob({ agBesteuerung: 'pauschal2' }),
      false,
    ],
    ['nach Lohnsteuermerkmalen gefragt', flat('minijob', 'elstam'), employer(), false],
    ['feste Stelle', person(), employer(), false],
  ])('%s', (_case, p, a, expected) => {
    expect(hints(p, a).includes(HINT)).toBe(expected);
    if (expected) expect(said(HINT, p, a)).toMatch(/Dienstverhältnis, Steuerklasse und Kirchen/);
  });
});

describe('the help on the 2 % wage tax', () => {
  it('names the contributions to a Versorgungswerk too (GfR 2026 I 2.1)', () => {
    expect(fieldOf('agBesteuerung').help).toMatch(/2 %[^.]*15 %[^.]*Versorgungswerk/);
  });
});

// § 257 Abs. 2 S. 1 SGB V: only who is free by the pay alone (§ 6 Abs. 1 Nr. 1) or by § 6 Abs. 3a, or
// exempted.
describe('the subsidy to a private health insurance', () => {
  const NONE = 'pkvZuschussFraglich';
  const privat = (more: Answers) =>
    person({ krankenversicherung: 'privat', pkvBescheinigung: 'folgt', ...more });
  const beamter = { status: 'beamter', beamtBeihilfe: true };
  const pension = {
    geburtsdatum: '1955-05-17',
    status: 'ruhestand',
    bezugPension: true,
    beamtBeihilfe: true,
  };
  const studierend = student({ krankenversicherung: 'privat', pkvBescheinigung: 'folgt' });
  it.each<[string, Answers, Answers, boolean]>([
    ['Beamter mit Beihilfe', privat(beamter), employer(), true],
    [
      'Beamter mit Beihilfe, legt sie vor',
      privat({ ...beamter, pkvBescheinigung: 'liegtBei' }),
      employer(),
      true,
    ],
    [
      'Beamter mit Beihilfe, möchte keinen',
      privat({ ...beamter, pkvBescheinigung: 'keinZuschuss' }),
      employer(),
      false,
    ],
    [
      'Beamter ohne Beihilfe',
      privat({ status: 'beamter', beamtBeihilfe: false }),
      employer(),
      false,
    ],
    ['Pension mit Beihilfe', privat(pension), employer(), true],
    ['hauptberuflich selbständig', privat(selfEmployed), employer(), true],
    [
      'nebenbei selbständig',
      privat({ status: 'selbstaendig', selbstHauptberuf: false }),
      employer(),
      false,
    ],
    ['Werkstudent', studierend, werkstudent(), true],
    ['Studentin in einer festen Stelle', studierend, employer(), false],
    ['Arbeitnehmer über der JAEG', privat({}), employer({ agMonatsentgelt: '9000.00' }), false],
  ])('%s', (_case, p, a, expected) => {
    expect(hints(p, a).includes(NONE)).toBe(expected);
  });

  it('is promised to nobody who is not entitled to it', () => {
    expect(said('pkvBescheinigungFolgt', privat({}), employer())).toMatch(/nur.*Anspruch/);
    expect(fieldOf('pkvBescheinigung').help).toMatch(/Beihilfe.*„Ich möchte keinen Zuschuss\.“/);
  });
});

describe('a Freiwilligen- or Wehrdienst and a temporary job (GfR 2026 B 2.3.3.1, B 2.3.3.3)', () => {
  const HINT = 'dienstVorBeginnBeendet';
  const until = (dienstBis: string) =>
    person({ artLautVereinbarung: 'aushilfe', status: 'dienst', dienstBis, vorbeschJahr: false });

  it('is not berufsmäßig next to the service: the reason for the question says so', () => {
    expect(fieldOf('dienstBis').because).toMatch(/neben .* nicht berufsmäßig/i);
  });

  it('names a service that is over before the start', () => {
    expect(proposals(until('2026-02-28'), twoMonths())).toBe('110 · 0000');
    expect(said(HINT, until('2026-02-28'), twoMonths())).toMatch(/Status/);
    expect(hints(until('2026-03-01'), twoMonths())).not.toContain(HINT);
    expect(hints(until('2026-08-31'), twoMonths())).not.toContain(HINT);
  });
});
