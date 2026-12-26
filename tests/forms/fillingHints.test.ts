// Hints shown while filling in (Tobias 2026-11-04, a tester: "SV-Nummer, Buchstabe und
// Anfangsbuchstabe Geburtsname stimmen nicht überein – kein Hinweis?"): the check hint existed, but
// only the Kanzlei saw it. A hint marked `showWhileFilling` now warns the person right after the
// answer it reads and stands at the top of the summary; it never blocks, and the Kanzlei's own
// notes stay hidden from the person.
import { join } from 'node:path';
import { parseFormDefinition } from '../../src/logic/formDefinition';
import { fillingHints, hintFields } from '../../src/logic/hints';
import {
  answer,
  deferEmptied,
  editFromSummary,
  enterRole,
  passingWarnings,
  startSession,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { FIXTURE_FORMS_DIR, FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { QUESTIONNAIRE_ID } from '../support/sample';
import { employer, form, person as employee, withBoth } from '../support/svRegeln';

const sofort = registeredFrom(readJson(join(FORMS_DIR, 'sofortmeldung', '1.1.0.json')));
const personal = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));

const must = (result: SessionResult): Session => {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
};
const warningsOf = (result: SessionResult) => (result.ok ? result.warnings.join(' ') : '');

// 65 170590 M 520: born 17.05.1990, letter M, serial 52 (women 50–99).
const PERSON = {
  familienname: 'Musterfrau',
  vorname: 'Erika',
  namensbestandteile: false,
  geburtsnameWieFamilienname: true,
  geburtsdatum: '17.05.1990',
  geborenInDeutschland: true,
  geburtsort: 'Musterstadt',
  geschlecht: 'weiblich',
};

function person(values: Readonly<Record<string, unknown>>): Session {
  return Object.entries(values).reduce(
    (s, [id, raw]) => must(answer(s, id, raw)),
    must(enterRole(startSession(sofort, QUESTIONNAIRE_ID), 'person')),
  );
}

describe('a hint shown while filling in (Sofortmeldung 1.1.0)', () => {
  it('warns also when an answer just deleted is skipped, as „Weiter“ does (audit 2026-12-24)', () => {
    const before = must(
      answer(
        person({ ...PERSON, geburtsnameWieFamilienname: false, geburtsname: 'Schmidt' }),
        'versicherungsnummer',
        '65 170590 M 520',
      ),
    );
    const emptied = warningsOf(answer(before, 'geburtsdatum', null));
    expect(emptied).toContain('Anfangsbuchstabe des Geburtsnamens: S.');
    expect(warningsOf(deferEmptied(before, 'geburtsdatum'))).toBe(emptied);
  });

  it('warns right after the SV number when its letter does not fit the birth name', () => {
    const before = person({
      ...PERSON,
      geburtsnameWieFamilienname: false,
      geburtsname: 'Schmidt',
    });
    const result = answer(before, 'versicherungsnummer', '65 170590 M 520');
    expect(result.ok).toBe(true);
    expect(warningsOf(result)).toContain('Die Versicherungsnummer passt nicht ganz');
    expect(warningsOf(result)).toContain(
      'Buchstabe in der Versicherungsnummer: M; Anfangsbuchstabe des Geburtsnamens: S.',
    );
  });

  it('says nothing when the SV number fits birth date, birth name and gender', () => {
    const result = answer(person(PERSON), 'versicherungsnummer', '65 170590 M 520');
    expect(warningsOf(result)).toBe('');
  });

  it('warns again when an earlier answer it reads is changed later', () => {
    const filled = must(answer(person(PERSON), 'versicherungsnummer', '65 170590 M 520'));
    const changed = answer(filled, 'geburtsdatum', '18.05.1990');
    expect(warningsOf(changed)).toContain(
      'Geburtsdatum in der Versicherungsnummer: 17.05.90; angegeben: 18.05.1990.',
    );
  });

  it('lists the hint for the summary with the field to change', () => {
    const filled = must(
      answer(
        person({ ...PERSON, geburtsnameWieFamilienname: false, geburtsname: 'Schmidt' }),
        'versicherungsnummer',
        '65 170590 M 520',
      ),
    );
    const checks = fillingHints(filled.questionnaire, sofort.definition, 'person');
    expect(checks.map((c) => c.id)).toEqual(['versicherungsnummerWeichtAb']);
    expect(checks[0]?.fields[0]).toBe('versicherungsnummer');
  });

  it('shows the person only hints marked for it, never the Kanzlei notes', () => {
    const marked = (personal.definition.checkHints ?? [])
      .filter((h) => h.showWhileFilling)
      .map((h) => h.id);
    expect(marked.sort()).toEqual([
      'bicPasstNichtZurIban',
      'plzAuslandFormat',
      'versicherungsnummerWeichtAb',
    ]);
    // The Kanzlei note on Arbeitslosengeld holds for these answers, but the person never sees it.
    const s = Object.entries({
      status: 'arbeitslos',
      leistungArbeitslos: 'arbeitslosengeld',
    }).reduce(
      (current, [id, raw]) => must(answer(current, id, raw)),
      must(enterRole(startSession(personal, QUESTIONNAIRE_ID), 'person')),
    );
    const note = personal.definition.checkHints?.find((h) => h.id === 'arbeitslosengeld');
    expect(note?.when).toEqual({ field: 'leistungArbeitslos', equals: 'arbeitslosengeld' });
    expect(fillingHints(s.questionnaire, personal.definition, 'person')).toEqual([]);
  });
});

describe('definition rule for showWhileFilling', () => {
  const base = sofort.definition;
  const withHint = (hint: Record<string, unknown>) =>
    parseFormDefinition({ ...base, checkHints: [...(base.checkHints ?? []), hint] });

  it('accepts a hint that reads one role only', () => {
    expect(
      withHint({
        id: 'nurPerson',
        when: { field: 'geborenInDeutschland', equals: false },
        message: 'x',
        showWhileFilling: true,
      }).ok,
    ).toBe(true);
  });

  it('refuses a hint shown while filling that reads two roles', () => {
    const parsed = withHint({
      id: 'zweiRollen',
      when: {
        all: [
          { field: 'geborenInDeutschland', equals: false },
          { field: 'agBranche', equals: 'bau' },
        ],
      },
      message: 'x',
      showWhileFilling: true,
    });
    expect(parsed.ok).toBe(false);
    expect(JSON.stringify(parsed)).toContain('reads the answers of one role only');
  });

  it('names the fields a hint reads, test arguments before those of its condition', () => {
    const hint = base.checkHints?.find((h) => h.id === 'versicherungsnummerWeichtAb');
    expect(hint && hintFields(hint)).toEqual([
      'versicherungsnummer',
      'geburtsdatum',
      'geburtsname',
      'familienname',
      'geschlecht',
    ]);
    // „ändern“ at the hint leads to the first of them: the end date, not the kind of employment.
    expect(
      hintFields({
        when: { field: 'agBeschaeftigungsart', equals: 'kurzfristig' },
        test: { fn: 'spaeterAls', args: ['agBefristetBis', 'agKurzfristigBis'] },
      }),
    ).toEqual(['agBefristetBis', 'agKurzfristigBis', 'agBeschaeftigungsart']);
  });
});

// Audit 2026-12-25: the reporting month changed from the summary left the absences of the old month in
// the report; only the calendar page, which is not shown again, named them.
describe('days marked outside the month of their calendar (draft Monatsmeldung)', () => {
  const monat = registeredFrom(readJson(join(FIXTURE_FORMS_DIR, 'lohnmeldung', '0.1.0.json')));
  const report = (monatswechsel: string) => {
    const before = Object.entries({
      abrechnungsmonat: '11.2026',
      mitarbeitende: [
        {
          rowId: 'r1',
          maName: 'Muster, Mia',
          maVerguetungsart: 'monatsentgelt',
          maVerguetung: '2.400',
          maFehltage: ['2026-11-03:urlaub', '2026-11-04:urlaub', '2026-12-01:krank'],
        },
        {
          rowId: 'r2',
          maName: 'Beispiel, Max',
          maVerguetungsart: 'monatsentgelt',
          maVerguetung: '2.400',
          maFehltage: ['2026-12-02:krank'],
        },
      ],
    }).reduce(
      (s, [id, raw]) => must(answer(s, id, raw)),
      must(enterRole(startSession(monat, QUESTIONNAIRE_ID), 'arbeitgeber')),
    );
    return answer(before, 'abrechnungsmonat', monatswechsel);
  };
  const hintsOf = (result: SessionResult) =>
    fillingHints(must(result).questionnaire, monat.definition, 'arbeitgeber');

  it('are named after the change and in the summary, with the way to the table', () => {
    const changed = report('12.2026');
    const hints = hintsOf(changed);
    expect(hints).toEqual([
      {
        id: 'calendarOutside:maFehltage',
        message:
          '„Urlaub und Krankheit“: Es sind Tage außerhalb des angegebenen Monats markiert (Abrechnungsmonat: Dezember 2026).',
        detail: ['Muster, Mia: Urlaub (2 Tage): 03.–04.11.2026.'],
        fields: ['mitarbeitende', 'abrechnungsmonat'],
      },
    ]);
    expect(warningsOf(changed)).toContain(hints[0]?.message);
  });

  it('are named per person, none once every day lies in the month', () => {
    expect(hintsOf(report('11.2026')).map((hint) => hint.detail)).toEqual([
      ['Muster, Mia: krank (1 Tag): 01.12.2026.', 'Beispiel, Max: krank (1 Tag): 02.12.2026.'],
    ]);
    const s = must(report('12.2026'));
    const cleared = answer(s, 'mitarbeitende', [
      { rowId: 'r1', maName: 'Muster, Mia', maFehltage: ['2026-12-01:krank'] },
    ]);
    expect(hintsOf(cleared)).toEqual([]);
  });
});

describe('answers of the person that contradict each other (Personalfragebogen 1.4.0)', () => {
  it('are named before the person signs', () => {
    const answers = employee({ dienstverhaeltnis: 'erstes', steuerklasse: '2', kinder: false });
    const q = withBoth(answers, employer(), form);
    expect(fillingHints(q, form.definition, 'person').map((h) => h.id)).toContain(
      'kinderFreibetragOhneKinder',
    );
  });
});

// Audit 2026-12-25: a hint came with the first of the answers it reads — an ordinary week of five days
// at 8 hours was called too short for Vollzeit on four of its five pages.
describe('a hint waits for the answers still to come (Personalfragebogen 1.4.0)', () => {
  const LAW = /Vollzeit mit weniger als 35 Wochenstunden/;
  const WEEK = ['agStdMo', 'agStdDi', 'agStdMi', 'agStdDo', 'agStdFr'];
  const fresh = (role: string) => must(enterRole(startSession(form, QUESTIONNAIRE_ID), role));
  const given = (s: Session, answers: Readonly<Record<string, unknown>>) =>
    Object.entries(answers).reduce((at, [id, raw]) => must(answer(at, id, raw)), s);
  const employed = () =>
    given(fresh('arbeitgeber'), {
      agBeschaeftigungsart: 'svpflichtig',
      agArbeitszeitform: 'vollzeit',
      agArbeitszeitmodell: 'festeTage',
      agArbeitstageFest: ['mo', 'di', 'mi', 'do', 'fr'],
    });
  /** The days answered one after the other, with whether the hint came at each. */
  const week = (s: Session, hours: string) =>
    WEEK.reduce(
      ({ at, said }, day) => {
        const result = answer(at, day, hours);
        return { at: must(result), said: [...said, LAW.test(warningsOf(result))] };
      },
      { at: s, said: [] as boolean[] },
    );

  it('says nothing while the days of an ordinary full-time week are entered', () => {
    expect(week(employed(), '8').said).toEqual([false, false, false, false, false]);
  });

  it('comes once, with the last day, where the week really is short', () => {
    expect(week(employed(), '6').said).toEqual([false, false, false, false, true]);
  });

  it('comes at once for a day changed later, from the summary or gone back to', () => {
    const { at } = week(employed(), '8');
    expect(warningsOf(answer(at, 'agStdMo', '1'))).toMatch(LAW);
    expect(warningsOf(answer(editFromSummary(at, 'agStdMo'), 'agStdMo', '1'))).toMatch(LAW);
  });

  it('waits for the days a change from the summary opens', () => {
    const { at } = week(employed(), '7');
    const days = editFromSummary(at, 'agArbeitstageFest');
    const six = answer(days, 'agArbeitstageFest', ['mo', 'di', 'mi', 'do', 'fr', 'sa']);
    // 35 hours already; four on Friday are made up for on Saturday.
    const short = answer(must(six), 'agStdFr', '4');
    expect(warningsOf(short)).not.toMatch(LAW);
    expect(warningsOf(answer(must(short), 'agStdSa', '1'))).toMatch(LAW);
  });

  it('waits for a preselected question nobody has passed yet', () => {
    const retired = /im Ruhestand/i;
    const status = answer(
      given(fresh('person'), { geburtsdatum: '17.05.1958' }),
      'status',
      'ruhestand',
    );
    const pension = answer(must(status), 'bezugRente', false);
    const none = answer(must(pension), 'bezugPension', false);
    expect([status, pension, none].map((result) => retired.test(warningsOf(result)))).toEqual([
      false,
      false,
      true,
    ]);
    // „Weiter“ on the preselected „Nein“ is an answer as well.
    expect(passingWarnings(must(pension), 'bezugPension').join(' ')).toMatch(retired);
    expect(passingWarnings(must(status), 'bezugRente')).toEqual([]);
  });
});

// Audit 2026-12-26: 1,39 € in the hour, typed for 13,90 €, passed without a word to anyone.
describe('a pay below the minimum wage (Personalfragebogen 1.5.0)', () => {
  const LAW = /unter dem gesetzlichen Mindestlohn/;
  const filled = (answers: Readonly<Record<string, unknown>>) =>
    Object.entries({
      agBeschaeftigungsbeginn: '01.02.2027',
      agBeschaeftigungsart: 'svpflichtig',
      agArbeitszeitform: 'vollzeit',
      agArbeitszeitmodell: 'gleitzeit',
      ...answers,
    }).reduce(
      (at, [id, raw]) => must(answer(at, id, raw)),
      must(enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber')),
    );
  const summaryOf = (s: Session) => fillingHints(s.questionnaire, form.definition, 'arbeitgeber');

  it('is named to the employer once the hours are given, and leads back to the hourly wage', () => {
    const wage = { agEntgeltArt: 'stundenlohn', agStundenlohn: '1,39', agErwartetMonat: '2.500' };
    const hours = answer(filled(wage), 'agWochenstunden', '40');
    expect(warningsOf(hours)).toMatch(LAW);
    expect(warningsOf(hours)).toContain(
      'Stundenlohn 1,39 €; gesetzlicher Mindestlohn 2027: 14,60 €.',
    );
    const [hint] = summaryOf(must(hours));
    expect(hint).toMatchObject({ id: 'mindestlohnUnterschritten' });
    expect(hint?.fields[0]).toBe('agStundenlohn');
    const corrected = answer(must(hours), 'agStundenlohn', '14,60');
    expect(warningsOf(corrected)).not.toMatch(LAW);
    expect(summaryOf(must(corrected))).toEqual([]);
  });

  // At the Kanzlei the hint on the 2.000 € says it instead (tests/faelle/…/mindestlohn.json).
  it('is named to the employer also where only the Kanzlei reads the hint on the limit', () => {
    const pay = { agEntgeltArt: 'monatsentgelt', agMonatsentgelt: '1.740' };
    expect(warningsOf(answer(filled(pay), 'agWochenstunden', '40'))).toMatch(LAW);
  });
});
