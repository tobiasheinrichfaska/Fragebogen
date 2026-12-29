// „Vollständig und ohne Widersprüche.“ at the Kanzlei (audit 2026-12-26): the sentence looked at the
// form's consistency rules only and stood right below a check hint that said two answers differ. Which
// hints say so is known by id (src/logic/contradictingHints.ts); this test asks for a decision about
// every hint of a form, published or draft, whose wording speaks of answers that do not fit.
import { CONTRADICTING_HINTS, namesContradiction } from '../../src/logic/contradictingHints';
import { completeText } from '../../src/logic/kanzlei';
import type { MergeGroup } from '../../src/logic/merge';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import { personSigned } from '../support/sample';

const WITHOUT = { text: 'Vollständig und ohne Widersprüche.', toClarify: false };
const TO_CLARIFY = { text: 'Vollständig. Bitte noch die Prüfhinweise klären.', toClarify: true };

const hintsOfForms = [...definitionFiles(FORMS_DIR), ...definitionFiles(DRAFTS_DIR)]
  .filter(({ file }) => file.endsWith('.json'))
  .flatMap(({ path }) => {
    const { definition } = registeredFrom(readJson(path));
    const version = `${definition.id} ${definition.version}`;
    return (definition.checkHints ?? []).map(({ id, message }) => ({ version, id, message }));
  });

/** How a hint says that two answers do not go together. */
const WORDING =
  /weich(t|en)\b.*\bab\b|pass(t|en)\b.* nicht|passt nur|Widerspr|(, |ist |sind |rechnen |wurde )aber\b|beendet, bevor|Tippfehler|mehr als 10 Wochenstunden|vor dem ersten Tag|liegt vor (dem|der)/;

/** Hints of that wording that leave the answers alone: each may be right as it was given. */
const NO_CONTRADICTION: Readonly<Record<string, string>> = {
  vertragsbeginnWeichtAb: 'both days may be right, the contract may begin on a Sunday',
  wenigerTageOhnePauschale: 'explains why a number was not asked',
  weitereBezuegeImMinijob: 'other pay to be looked at, stated by one side',
  weitereBezuegeImMinijobStudentenjob: 'the same',
  weitereBezuegeImUebergangsbereich: 'the same',
  weitereBezuegeInAusbildung: 'the same',
  weitereBezuegeAnJaeg: 'the same',
  pkvZuschussFraglich: 'whether a subsidy is due',
  befreiungsantragNichtGefragt: 'a paper that came although the question was not asked',
  saisonarbeitNichtGefragtBerufsmaessig: 'a question left to the Kanzlei',
  krankenkasseNichtGefragt: 'the same; that the two parts differ says artWeichtAb',
  krankenkasseNichtGefragtBerufsmaessig: 'the same',
  befristungNichtSchriftlich: 'something still to be done',
  befristungNichtSchriftlichAenderung: 'the same',
  pauschalsteuerLaufend: 'the tax has a condition the form does not ask',
  schwerbehinderungAbgelaufen: 'a paper that has expired',
  agSvAuslandOhneA1: 'a paper that is missing',
  aenderungNichtNachgewiesen: 'the same',
  praktikumsvertragFehlt: 'the same',
  ausbildungsvertragFehlt: 'the same',
  versorgungswerkBeantragt: 'a decision still to come',
  fristSehrKurz: 'a short notice period may be agreed',
  rechtsformAndere: 'a legal form the text was not written for',
  rechtsformOffen: 'an answer nobody knew',
  arbeitstageWechselnd: 'something to find out',
  keinZahlungsnachweis: 'a paper that is missing',
};

describe('the hints that name a contradiction', () => {
  it('are decided for every hint of a form that speaks of answers not going together', () => {
    const undecided = hintsOfForms.filter(
      ({ id, message }) =>
        WORDING.test(message) && !CONTRADICTING_HINTS.has(id) && !(id in NO_CONTRADICTION),
    );
    expect(hintsOfForms.length).toBeGreaterThan(500);
    expect([...new Set(undecided.map(({ version, id }) => `${version}: ${id}`))]).toEqual([]);
  });

  // Found on review 2026-12-26: a hint split into two for two kinds of employment, only one was listed.
  it('are decided alike for hints of the same words', () => {
    const listed = new Set(
      hintsOfForms.filter(({ id }) => CONTRADICTING_HINTS.has(id)).map(({ message }) => message),
    );
    const apart = hintsOfForms.filter(
      ({ id, message }) => !CONTRADICTING_HINTS.has(id) && listed.has(message),
    );
    expect(listed.size).toBeGreaterThan(50);
    expect([...new Set(apart.map(({ version, id }) => `${version}: ${id}`))]).toEqual([]);
  });

  it('exist, and are not at the same time the ones that are none', () => {
    const known = new Set(hintsOfForms.map(({ id }) => id));
    const listed = [...CONTRADICTING_HINTS, ...Object.keys(NO_CONTRADICTION)];
    expect(listed.filter((id) => !known.has(id))).toEqual([]);
    expect(Object.keys(NO_CONTRADICTION).filter((id) => CONTRADICTING_HINTS.has(id))).toEqual([]);
  });

  it.each([
    [
      'fromRole:erste',
      '„Erste Tätigkeitsstätte“ weicht ab: Arbeitgeber gibt „Ja“ an, im Teil „Person“ steht „Nein“.',
      true,
    ],
    [
      'fromRole:iban',
      '„IBAN“ weicht ab: Kanzlei gibt „a“ an, im Teil „Kontoinhaber“, der ohne diese Angabe abgeschlossen wurde, steht „b“ – bitte klären.',
      true,
    ],
    // The holder was asked to check the proposal and put another account in: nothing to clear up.
    [
      'fromRole:iban',
      '„IBAN“ geändert: Kanzlei hatte „a“ vorbelegt, im Teil „Kontoinhaber“ steht jetzt „b“.',
      false,
    ],
    ['fromRoleWithdrawn:iban', 'gibt die Kanzlei nicht mehr vor', true],
    ['notOffered:unterlagen', 'angekreuzt, was nicht zu den übrigen Angaben passt', true],
    ['prefilledLater:einschraenkungen', 'nach der Unterschrift geändert', true],
    ['calendarOutside:urlaub', 'Tage außerhalb des Monats', false],
    ['vertragsbeginnWeichtAb', 'Vertragsbeginn und erster Arbeitstag weichen ab.', false],
    ['artWeichtAb', 'Die Art der Beschäftigung weicht ab.', true],
  ])('%s', (id, message, expected) => {
    expect(namesContradiction({ id, message })).toBe(expected);
  });
});

describe('the closing sentence of a questionnaire at the Kanzlei', () => {
  const group = (over: Partial<MergeGroup>) =>
    completeText({
      questionnaire: personSigned(),
      gaps: [],
      contradictions: [],
      hints: [],
      ...over,
    });

  it('says „ohne Widersprüche“ only where nothing names one', () => {
    const hint = (id: string, message = '') => ({ id, message, detail: [] });
    expect(group({})).toEqual(WITHOUT);
    expect(group({ hints: [hint('abweichenderKontoinhaber')] })).toEqual(WITHOUT);
    expect(group({ hints: [hint('abweichenderKontoinhaber'), hint('artWeichtAb')] })).toEqual(
      TO_CLARIFY,
    );
  });

  it('says nothing while something is missing or contradicts itself', () => {
    expect(group({ gaps: [{ code: 'roleMissing', role: 'person', detail: [] }] })).toBeUndefined();
    expect(
      group({ contradictions: [{ message: 'Namen', left: 'a', right: 'b' }] as never }),
    ).toBeUndefined();
  });
});
