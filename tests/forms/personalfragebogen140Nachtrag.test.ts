// Personalfragebogen draft 1.4.0, 11 findings of the audit of 2026-12-25: pensions that do not run on
// the first day, agreed hours that exceed a Minijob, a request for the RV exemption nobody was asked
// about, answers for what a person or an employer does not have, and texts. "(p)" = "bitte prüfen".
// Fictitious persons. Not legal advice.
import { proposalLine } from '../../src/logic/derivations';
import { deuevHints } from '../../src/logic/deuevZeichen';
import { fieldsById, missingRequired, visibleFields, type PartData } from '../../src/logic/form';
import { checkHints, HINT_TESTS } from '../../src/logic/hints';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { availableOptions } from '../../src/logic/optionConditions';
import { createQuestionnaire, currentPart, startPart } from '../../src/logic/questionnaire';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';
import { assess, type Answers } from '../support/svCase';
import {
  employer,
  form,
  full,
  hints,
  minijob,
  person,
  praktikum,
  proposals,
  student,
  training,
  werkstudent,
  withBoth,
} from '../support/svRegeln';

const fieldOf = (id: string) => {
  const field = fieldsById(form.definition).get(id);
  if (field === undefined) throw new Error(id);
  return field;
};
const hintText = (id: string, p: Answers, a: Answers) => {
  const hint = checkHints(withBoth(p, a, form), form.definition).find((h) => h.id === id);
  return hint ? [hint.message, ...hint.detail].join(' ') : undefined;
};

describe('a pension that does not run on the first day of the job', () => {
  const start = { agBeschaeftigungsbeginn: '2027-02-01' };
  const disabled = (bis: string) =>
    person({
      status: 'sonstiges',
      bezugRente: true,
      rentenart: 'emVoll',
      renteSeit: '2024-01-01',
      emBefristetBis: bis,
    });

  it('asks both questions for the start of this job', () => {
    for (const id of ['bezugRente', 'bezugPension']) {
      expect(fieldOf(id).question).toMatch(/wenn diese Beschäftigung beginnt/);
      expect(fieldOf(id).help).toMatch(
        /Es zählt der Beginn dieser Beschäftigung, nicht der heutige/,
      );
    }
  });

  it('names an Erwerbsminderungsrente that ends before the start', () => {
    expect(hintText('renteVorBeginnBeendet', disabled('2026-12-31'), employer(start))).toMatch(
      /rechnen aber mit einer laufenden Rente/,
    );
    for (const bis of ['2027-02-01', '2028-12-31']) {
      expect(hints(disabled(bis), employer(start))).not.toContain('renteVorBeginnBeendet');
    }
  });

  it('names a Rente or Pension that begins only later', () => {
    const rente = (renteSeit: string) => person({ ...full, renteSeit, geburtsdatum: '1962-05-17' });
    const pension = (pensionSeit: string) =>
      person({
        status: 'ruhestand',
        bezugPension: true,
        pensionArt: 'alter',
        pensionSeit,
        beamtBeihilfe: false,
      });
    expect(hints(rente('2027-06-01'), employer(start))).toContain('renteNachBeginn');
    expect(hints(rente('2027-06-01'), minijob(start))).toContain('renteNachBeginn');
    expect(hints(pension('2027-06-01'), employer(start))).toContain('pensionNachBeginn');
    // The first day itself counts as running.
    expect(hints(rente('2027-02-01'), employer(start))).not.toContain('renteNachBeginn');
    expect(hints(pension('2027-02-01'), employer(start))).not.toContain('pensionNachBeginn');
  });
});

describe('papers with one name only, an incomplete birth date or an address without a street', () => {
  it('takes „+“ for the missing name without a warning and names it in the help', () => {
    expect(deuevHints('vorname', '+')).toEqual([]);
    expect(deuevHints('familienname', '+')).toEqual([]);
    expect(deuevHints('vorname', 'A+')).toContain('deuev.zeichen');
    expect(deuevHints('vorname', '++')).toContain('deuev.zeichen');
    expect(deuevHints('wohnort', '+')).toContain('deuev.zeichen');
    for (const id of ['vorname', 'agVorname']) expect(fieldOf(id).help).toContain('„+“');
    expect(normalizeFieldValue(fieldOf('vorname'), '+')).toMatchObject({ ok: true, value: '+' });
  });

  it('says what to enter when the day or the month of birth is missing, and tells the Kanzlei', () => {
    expect(fieldOf('geburtsdatum').help).toContain(
      'Fehlt im Ausweis Tag oder Monat, tragen Sie dafür 01 ein',
    );
    expect(fieldOf('geburtsort').help).toContain('„unbekannt“');
    const foreigner = (geburtsdatum: string) =>
      person({
        geburtsdatum,
        deutscheStaatsangehoerigkeit: false,
        andereStaatsangehoerigkeit: 'afghanisch',
      });
    expect(hintText('geburtsdatumUnvollstaendig', foreigner('1990-01-01'), employer())).toMatch(
      /00 statt 01.*Alter ist dann unsicher/,
    );
    expect(hints(foreigner('1990-05-01'), employer())).toContain('geburtsdatumUnvollstaendig');
    expect(hints(foreigner('1990-05-17'), employer())).not.toContain('geburtsdatumUnvollstaendig');
    // Of Germans a complete date is always reported.
    expect(
      hints(person({ geburtsdatum: '1990-01-01', deutscheStaatsangehoerigkeit: true }), employer()),
    ).not.toContain('geburtsdatumUnvollstaendig');
  });

  it('says what to enter for an address without a street name', () => {
    expect(fieldOf('strassenname').help).toMatch(/keinen Straßennamen[^.]*Ortsteils/);
  });
});

it('names every answer about a reduced ability to work in the privacy notice', () => {
  const text = form.definition.infoBlocks.find((block) => block.id === 'datenschutz')?.text ?? '';
  expect(text).toMatch(
    /Rente wegen Erwerbsminderung oder Berufsunfähigkeit[^.]*Pension wegen Dienstunfähigkeit/,
  );
});

describe('agreed hours that give a claim above the Minijob limit (Geringfügigkeits-Richtlinien B 2.2.1)', () => {
  const id = 'minijobAnspruchUeberGrenze';
  const hours = (n: string): Answers => ({ agWochenstunden: n });
  const wage = (rate: string, expected: string): Answers => ({
    agEntgeltArt: 'stundenlohn',
    agStundenlohn: rate,
    agErwartetMonat: expected,
    agMonatsentgelt: null,
  });

  it('is named where more than ten hours a week or the hourly wage lead above the limit', () => {
    expect(hintText(id, person(), minijob(hours('40.00')))).toMatch(/40 Wochenstunden/);
    expect(
      hintText(id, person(), minijob({ ...hours('30.00'), ...wage('15.00', '500.00') })),
    ).toMatch(/30 Wochenstunden × 15,00 € × 13 : 3 = 1\.950,00 €/);
    // Nine hours: the minimum wage stays below the limit, 20 € an hour do not.
    expect(hints(person(), minijob(hours('9.00')))).not.toContain(id);
    expect(hints(person(), minijob({ ...hours('9.00'), ...wage('20.00', '500.00') }))).toContain(
      id,
    );
    expect(hints(person(), minijob(hours('10.00')))).not.toContain(id);
  });

  it('reads every working-time model with known hours; more than ten on call keep their own hint', () => {
    const fixed = { agArbeitszeitmodell: 'festeTage', agWochenstunden: null };
    const days = { agArbeitstageFest: ['mo', 'di'], agStdMo: '8.00', agStdDi: '8.00' };
    expect(hints(person(), minijob({ ...fixed, ...days }))).toContain(id);
    const onCall = (n: string): Answers => ({
      agArbeitszeitmodell: 'abruf',
      agWochenstunden: null,
      agAbrufWochenstunden: n,
    });
    expect(hints(person(), minijob(onCall('15.00')))).toContain('minijobAbruf');
    expect(hints(person(), minijob(onCall('15.00')))).not.toContain(id);
    expect(hints(person(), minijob({ ...onCall('8.00'), ...wage('20.00', '500.00') }))).toContain(
      id,
    );
  });

  it('covers a Werkstudent job and a voluntary internship at Minijob pay, nothing else', () => {
    const low = { agMonatsentgelt: '500.00' };
    // The same hint, left out where such a job is short-term (audit 2026-12-25).
    const ofStudent = `${id}Studentenjob`;
    expect(hints(student(), werkstudent({ ...low, ...hours('18.00') }))).toContain(ofStudent);
    expect(hints(student(), praktikum({ ...low, ...hours('38.00') }))).toContain(ofStudent);
    expect(hints(student(), werkstudent(hours('18.00')))).not.toContain(ofStudent);
    expect(
      hints(student(), praktikum({ ...low, ...hours('38.00'), agPraktikumArt: 'pflichtStudium' })),
    ).not.toContain(ofStudent);
    expect(hints(person(), employer(hours('38.00')))).not.toContain(id);
    expect(hints(person(), training({ ...low, ...hours('38.00') }))).not.toContain(id);
  });

  it('leaves out pay converted into a bAV and years without known values', () => {
    const run = HINT_TESTS.rechtsanspruchUeberGeringfuegigkeitsgrenze?.run;
    const values = (n: string, rate: string | null, on: string, ...bav: (string | string[])[]) => [
      'wechselnd',
      n,
      ...Array<null>(12).fill(null),
      rate,
      '500.00',
      null,
      null,
      null,
      on,
      ...bav,
    ];
    // 10 h × 14.50 € = 628.33 €; less 50 € converted within the limit of 603 €.
    expect(run?.(values('10.00', '14.50', '2026-03-01'))?.holds).toBe(true);
    expect(
      run?.(values('10.00', '14.50', '2026-03-01', 'umwandlung', ['50.00'], ['0.00']))?.holds,
    ).toBe(false);
    expect(run?.(values('40.00', null, '2030-03-01'))).toBeUndefined();
    expect(run?.(['schicht', ...values('40.00', null, '2026-03-01').slice(1)])).toBeUndefined();
  });

  const bonus = (amount: string): Answers => ({
    agEinmalzahlungen: [
      { rowId: 'r1', ezArt: 'bonus', ezBetrag: amount, ezMonat: '12', ezAnspruch: true },
    ],
  });

  it('stays quiet where the stated pay is no Minijob in the year of the start', () => {
    const at = (pay: string, n: string): Answers => ({ agMonatsentgelt: pay, ...hours(n) });
    // 2026: 603 €, so these are above it although below the 633 € of 2027.
    expect(hints(person(), employer({ ...hours('10.20'), ...wage('14.00', '618.80') }))).toEqual(
      expect.not.arrayContaining([id]),
    );
    expect(hints(person(), employer(at('626.37', '10.40')))).not.toContain(id);
    expect(hints(person(), employer({ ...at('600.00', '10.40'), ...bonus('1200.00') }))).toEqual(
      expect.not.arrayContaining([id]),
    );
    expect(hints(person(), minijob(at('620.00', '10.40')))).toContain('minijobUeberGrenze');
    expect(hints(person(), minijob(at('620.00', '10.40')))).not.toContain(id);
    // Within the limit of the year it still speaks, for 2027 up to 633 €.
    expect(hints(person(), employer(at('600.00', '10.40')))).toContain(id);
    const later = { agBeschaeftigungsbeginn: '2027-03-01' };
    expect(hints(person(), employer({ ...at('620.00', '12.00'), ...later }))).toContain(id);
    // A bonus lifts the claim as it lifts the pay: 500 € + 50 €, but 9.9 h × 13.90 € + 50 €.
    expect(
      hintText(id, person(), employer({ ...at('500.00', '9.90'), ...bonus('600.00') })),
    ).toMatch(/646,31 €/);
  });

  it('asks for the uniform RV exemption only at the pay of a Minijob in the year of the start', () => {
    const wish = {
      artLautVereinbarung: 'werkstudent',
      rvBefreiungWunsch: 'ja',
      weitereBeschaeftigung: true,
      // Next to a main job this Minijob is the first one, whatever the other pays.
      weitereJobs: ['svpflichtig', 'minijob'].map((jobArt, i) => ({
        rowId: `r${String(i + 1)}`,
        jobArbeitgeber: `Betrieb ${String(i + 1)}`,
        jobArt,
        jobSeit: '2027-04-01',
        jobEntgeltMonat: '300.00',
      })),
    };
    const reminded = (on: string, pay: string) =>
      hints(
        student(wish),
        werkstudent({ agMonatsentgelt: pay, agBeschaeftigungsbeginn: on }),
      ).includes('minijobBefreiungEinheitlich');
    expect(reminded('2026-03-01', '603.00')).toBe(true);
    expect(reminded('2026-03-01', '626.00')).toBe(false);
    expect(reminded('2027-03-01', '626.00')).toBe(true);
  });

  describe('and above the Übergangsbereich (§ 20 Abs. 2 SGB IV)', () => {
    const above = 'entgeltAnspruchUeberUebergangsbereich';
    const at = (pay: string, n: string): Answers => ({ agMonatsentgelt: pay, ...hours(n) });

    it('is named with both amounts, by the hourly wage or the minimum wage', () => {
      expect(
        hintText(above, person(), employer({ ...hours('40.00'), ...wage('14.00', '1950.00') })),
      ).toMatch(/1\.950,00 €.*40 Wochenstunden × 14,00 € × 13 : 3 = 2\.426,67 €/);
      expect(hintText(above, person(), employer(at('1950.00', '40.00')))).toMatch(
        /40 Wochenstunden × 13,90 € \(gesetzlicher Mindestlohn\) × 13 : 3 = 2\.409,33 €/,
      );
    });

    it('stays quiet where hours and pay agree, outside the range and in the lower case', () => {
      expect(hints(person(), employer(at('1950.00', '32.00')))).not.toContain(above);
      expect(hints(person(), employer(at('2100.00', '40.00')))).not.toContain(above);
      const low = hints(person(), employer(at('500.00', '40.00')));
      expect(low).toContain(id);
      expect(low).not.toContain(above);
      // 1.950 € + 100 € of the bonus are above 2.000 € already.
      expect(
        hints(person(), employer({ ...at('1950.00', '40.00'), ...bonus('1200.00') })),
      ).not.toContain(above);
    });

    it('leaves out Altersteilzeit with its halved pay and jobs outside the range by law', () => {
      expect(
        hints(
          person({ geburtsdatum: '1966-05-17' }),
          employer({
            agMonatsentgelt: '1950.00',
            agWochenstunden: null,
            agArbeitszeitform: 'vollzeit',
            agArbeitszeitmodell: 'altersteilzeit',
          }),
        ),
      ).not.toContain(above);
      expect(hints(person(), training(at('1500.00', '40.00')))).not.toContain(above);
      expect(
        hints(
          student(),
          praktikum({ ...at('1500.00', '40.00'), agPraktikumArt: 'pflichtStudium' }),
        ),
      ).not.toContain(`${above}Studentenjob`);
      expect(hints(student(), praktikum(at('1500.00', '40.00')))).toContain(`${above}Studentenjob`);
    });
  });
});

it('asks for the relatives the Statuskennzeichen is for, not for every relative', () => {
  const field = fieldOf('agBeziehung');
  expect(field.question).not.toMatch(/verwandt/);
  expect(field.question).toMatch(/Ehegatte.*Lebenspartner.*Abkömmling/);
  expect(field.help).toMatch(/Eltern, Geschwister[^.]*„Nein“/);
});

describe('a request for the RV exemption the person was not asked about (§ 6 Abs. 1b SGB VI)', () => {
  const received = { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-03-01' };
  const rvLine = (p: Answers, a: Answers) => {
    const { bgr } = assess(p, a, form);
    return bgr ? proposalLine(bgr) : '';
  };

  it('asks for a check and names it', () => {
    const p = person({ artLautVereinbarung: 'festeStelle' });
    expect(proposals(p, minijob(received))).toBe('109 · 6100 (p)');
    expect(rvLine(p, minijob(received))).toMatch(/Befreiungsantrag liegt[^.]*vor/);
    expect(hints(p, minijob(received))).toContain('befreiungsantragNichtGefragt');
    expect(proposals(p, minijob())).toBe('109 · 6100');
    expect(hints(p, minijob())).not.toContain('befreiungsantragNichtGefragt');
  });

  it('asks for a check too where the person said „Nein“, and for nothing where they said „Ja“', () => {
    const asked = (rvBefreiungWunsch: string) =>
      person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch });
    expect(proposals(asked('nein'), minijob(received))).toBe('109 · 6100 (p)');
    expect(hints(asked('nein'), minijob(received))).toContain('befreiungsantragOhneWunsch');
    expect(hints(asked('nein'), minijob(received))).not.toContain('befreiungsantragNichtGefragt');
    expect(proposals(asked('ja'), minijob(received))).toBe('109 · 6500');
  });

  it('can be recorded by an employer who fills in after the person', () => {
    const offered = (p: Answers, a: Answers) => {
      const q = withBoth(p, a, form);
      const data = (role: string): PartData => currentPart(q, role)?.data ?? {};
      return availableOptions(form.definition, fieldOf('agUnterlagen'), data('arbeitgeber'), data)
        .map((option) => option.id)
        .includes('rvBefreiung');
    };
    expect(offered(person(), minijob())).toBe(true);
    expect(offered(person(), employer({ agMonatsentgelt: '500.00' }))).toBe(true);
    expect(offered(student({ artLautVereinbarung: 'festeStelle' }), praktikum())).toBe(false);
    // Not a Minijob, already free of the RV, or a clear „Nein“.
    expect(offered(person(), employer())).toBe(false);
    expect(offered(person(), training({ agMonatsentgelt: '500.00' }))).toBe(false);
    expect(offered(person({ ...full, geburtsdatum: '1955-05-17' }), minijob())).toBe(false);
    expect(
      offered(person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' }), minijob()),
    ).toBe(false);
  });
});

describe('an employer without a Betriebsnummer or Steuernummer yet', () => {
  const missing = (answers: Answers) => {
    const q = withBoth(person(), answers, form);
    return missingRequired(
      form.definition,
      'arbeitgeber',
      currentPart(q, 'arbeitgeber')?.data ?? {},
    );
  };
  const shown = (answers: Answers) => {
    const q = withBoth(person(), answers, form);
    return visibleFields(
      form.definition,
      'arbeitgeber',
      currentPart(q, 'arbeitgeber')?.data ?? {},
    ).map((f) => f.id);
  };

  it('is asked for both numbers as before; „Ja“ is preselected', () => {
    const q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber'));
    expect(currentPart(q, 'arbeitgeber')?.data.agNummernVorhanden).toBe('beide');
    expect(missing(minijob())).toEqual(
      expect.arrayContaining(['agBetriebsnummer', 'agSteuernummer']),
    );
    expect(hints(person(), minijob())).not.toContain('betriebsnummerFehlt');
    expect(hints(person(), minijob())).not.toContain('steuernummerFehlt');
  });

  it.each<[string, boolean, boolean]>([
    ['keineBetriebsnummer', true, false],
    ['keineSteuernummer', false, true],
    ['keine', true, true],
  ])('can finish with „%s“, and the Kanzlei reads what is still to come', (answer, noBn, noSt) => {
    const job = minijob({ agNummernVorhanden: answer });
    expect(shown(job).includes('agBetriebsnummer')).toBe(!noBn);
    expect(shown(job).includes('agSteuernummer')).toBe(!noSt);
    expect(missing(job).includes('agBetriebsnummer')).toBe(!noBn);
    expect(missing(job).includes('agSteuernummer')).toBe(!noSt);
    expect(hints(person(), job).includes('betriebsnummerFehlt')).toBe(noBn);
    expect(hints(person(), job).includes('steuernummerFehlt')).toBe(noSt);
  });
});

it('no longer claims that the tax details of the person are missing', () => {
  const answered = student({
    artLautVereinbarung: 'werkstudent',
    dienstverhaeltnis: 'erstes',
    steuerklasse: '1',
    kirchensteuer: 'keine',
  });
  const text = hintText(
    'pauschalsteuerLaufend',
    answered,
    werkstudent({ agBesteuerung: 'pauschal25', agMonatsentgelt: '500.00' }),
  );
  expect(text).toMatch(/was davon hier fehlt, bitte erfragen/);
  for (const hint of form.definition.checkHints ?? []) {
    expect(hint.message).not.toMatch(/von der Person noch/);
  }
});

it('names the time limits of a farm next to the general ones', () => {
  const farm = minijob({ agLandwirtschaft: true, agMonatsentgelt: '900.00' });
  expect(hintText('minijobUeberGrenze', person(), farm)).toMatch(
    /in der Landwirtschaft 15 Wochen oder 90 Arbeitstage/,
  );
  expect(fieldOf('agBeschaeftigungsart').help).toMatch(
    /in der Landwirtschaft 15 Wochen oder 90 Arbeitstage/,
  );
});

// Audit 2026-12-25: three texts that were wrong for some of the people they reach.
describe('texts for a Pension, for skilled workers on a farm and for a waiver without a pension', () => {
  it('counts a taxed Pension or Betriebsrente like another employer (§ 38b Abs. 1 S. 2 Nr. 6 EStG)', () => {
    const help = fieldOf('dienstverhaeltnis').help;
    expect(help).toMatch(/nur diesen Arbeitgeber und keine Pension oder Betriebsrente/);
    expect(help).toMatch(/zählt dabei wie ein weiterer Arbeitgeber/);
  });

  it('names the Fachkräfte the 5 % are not for (§ 40a Abs. 3 S. 3 EStG)', () => {
    expect(fieldOf('agBesteuerung').help).toMatch(
      /5 % gelten nur .*nicht für land- und forstwirtschaftliche Fachkräfte/,
    );
  });

  it('claims no pension for someone never insured before the Regelaltersgrenze', () => {
    const never = person({
      geburtsdatum: '1955-05-17',
      status: 'haushalt',
      rvNieVersichert: 'nieVersichert',
      rvVerzicht: 'ja',
    });
    const text = hintText('verzichtFehlt', never, employer());
    expect(text).toMatch(/Altersvollrente, .* nie versichert oder Beiträge erstattet/);
    expect(text).not.toMatch(/trotz Vollrente oder Pension/);
  });
});
