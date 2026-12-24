// Persons, jobs and helpers of the tests that hold the Personalfragebogen 1.4.0 against the published
// 1.3.0 (svRegeln140.test.ts, svRegeln140Zeiten.test.ts). Fictitious persons.
import { activeExclusions, checkHints } from '../../src/logic/hints';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { formVersion } from './formFiles';
import { ok, QUESTIONNAIRE_ID } from './sample';
import { assess, shownValue, type Answers } from './svCase';

export const form = formVersion('personalfragebogen', '1.4.0');
export const before = formVersion('personalfragebogen', '1.3.0');

export const person = (more: Answers = {}): Answers => ({
  geburtsdatum: '1990-05-17',
  status: 'arbeitnehmer',
  grundsicherung: false,
  elternzeitAnderswo: false,
  bezugRente: false,
  artLautVereinbarung: 'festeStelle',
  weitereBeschaeftigung: false,
  krankenversicherung: 'gesetzlich',
  versorgungswerk: 'nein',
  ...more,
});
export const student = (more: Answers = {}) =>
  person({
    geburtsdatum: '2003-05-17',
    status: 'student',
    studienArt: 'vollzeit',
    urlaubssemester: false,
    fachsemester: '5',
    ueber20hJahr: false,
    ...more,
  });
export const employer = (more: Answers = {}): Answers => ({
  agAnlass: 'neueinstellung',
  agBeschaeftigungsbeginn: '2026-03-01',
  agEntgeltArt: 'monatsentgelt',
  agMonatsentgelt: '2500.00',
  agUeberJaeg: false,
  agBeschaeftigungsart: 'svpflichtig',
  agBefristet: false,
  agArbeitszeitform: 'teilzeit',
  agArbeitszeitmodell: 'wechselnd',
  agWochenstunden: '18.00',
  agBav: 'keine',
  ...more,
});
export const werkstudent = (more: Answers = {}) =>
  employer({
    agBeschaeftigungsart: 'werkstudent',
    agNurSemesterferien: false,
    agVorlesungszeitStunden: '18.00',
    agMonatsentgelt: '1200.00',
    ...more,
  });
export const praktikum = (more: Answers = {}) =>
  werkstudent({
    agBeschaeftigungsart: 'praktikum',
    agPraktikumArt: 'freiwillig',
    agPraktikumBis: '2026-12-31',
    ...more,
  });
export const training = (more: Answers = {}) =>
  employer({
    agBeschaeftigungsart: 'ausbildung',
    agAusserbetrieblich: false,
    agArbeitszeitform: 'vollzeit',
    ...more,
  });
export const allowance = (amount: string): Answers => ({
  agEntgeltArt: 'ausbildungsverguetung',
  agAusbildungsverguetung: [{ rowId: 'r1', avJahr: '1', avBetrag: amount }],
});
export const full = { bezugRente: true, rentenart: 'altersvoll', status: 'ruhestand' };
export const selfEmployed = { status: 'selbstaendig', selbstHauptberuf: true };
export const minijob = (more: Answers = {}) =>
  employer({ agBeschaeftigungsart: 'minijob', agMonatsentgelt: '500.00', ...more });
export const vorruhestand = (more: Answers = {}): Answers => ({
  agAnlass: 'neueinstellung',
  agBeschaeftigungsbeginn: '2026-03-01',
  agEntgeltArt: 'keines',
  agUeberJaeg: false,
  agBeschaeftigungsart: 'vorruhestand',
  agVorruhestandBetrag: '3000.00',
  ...more,
});

export const proposals = (p: Answers, a: Answers, of = form) => {
  const r = assess(p, a, of);
  return `${shownValue(r.pgr)} · ${shownValue(r.bgr)}`;
};
/** The questionnaire with the answers of both roles; an answer whose question is not asked is left out. */
export const withBoth = (p: Answers, a: Answers, of: typeof form) => {
  let q = createQuestionnaire(QUESTIONNAIRE_ID, of);
  for (const [role, answers] of [
    ['person', p],
    ['arbeitgeber', a],
  ] as const) {
    q = ok(startPart(q, of, role));
    // Two passes: a follow-up may stand before the answer that opens it.
    for (const pass of [1, 2]) {
      for (const [id, raw] of Object.entries(answers)) {
        const result = setValue(q, of, role, id, raw);
        if (result.ok) q = result.questionnaire;
        else if (pass === 2 && result.code !== 'fieldNotAvailable') throw new Error(id);
      }
    }
  }
  return q;
};
export const hints = (p: Answers, a: Answers, of = form) =>
  checkHints(withBoth(p, a, of), of.definition).map((h) => h.id);
/** The special cases the questionnaire refuses. */
export const exclusions = (p: Answers, a: Answers, of = form) =>
  activeExclusions(withBoth(p, a, of), of.definition).map((h) => h.id);

export function shortTerm(more: Answers = {}): Answers {
  return employer({
    agBeschaeftigungsart: 'kurzfristig',
    agMonatsentgelt: '1200.00',
    agKurzfristigBis: '2026-07-31',
    agKurzfristigArbeitstage: '90',
    agRahmenvereinbarung: false,
    agBefristet: true,
    agBefristetBis: '2026-07-31',
    ...more,
  });
}
