// Personalfragebogen 1.4.0: next to an old-age pension or a Pension wegen Alters, a training, a prescribed
// internship and a voluntary service get only combinations of keys DEÜV Anlage 16 allows, whatever the
// waiver says. A rule over a grid of combinations without one wanted value each; the cases with their
// wanted keys are in tests/faelle/personalfragebogen/ (rangfolge-personengruppen,
// rangfolge-monat-der-regelaltersgrenze, vorruhestandsgeld, jahresarbeitsentgeltgrenze). Fictitious
// persons. Not legal advice.
import { ANLAGE_16 } from '../support/anlage16';
import { assess, type Answers } from '../support/svCase';
import { allowance, employer, form, full, person, praktikum, training } from '../support/svRegeln';

const fsj = (more: Answers = {}) =>
  employer({ agBeschaeftigungsart: 'freiwilligendienst', agMonatsentgelt: '500.00', ...more });
const vorNach = (agMonatsentgelt = '900.00', more: Answers = {}) =>
  praktikum({ agPraktikumArt: 'pflichtVorNach', agMonatsentgelt, ...more });
const ausbildung = (amount = '1100.00', more: Answers = {}) =>
  training({ ...allowance(amount), agMonatsentgelt: undefined, ...more });
const known = (answers: Answers) =>
  Object.fromEntries(Object.entries(answers).filter(([, value]) => value !== undefined));

/** A full old-age pension after the Regelaltersgrenze, before it, and a Pension wegen Alters. */
const voll = (more: Answers = {}) =>
  person({ ...full, geburtsdatum: '1955-01-01', rvVerzicht: 'nein', ...more });
const frueh = (more: Answers = {}) => person({ ...full, geburtsdatum: '1963-01-01', ...more });
const pension = (more: Answers = {}) =>
  person({
    status: 'ruhestand',
    bezugPension: true,
    pensionArt: 'alter',
    beamtBeihilfe: true,
    krankenversicherung: 'privat',
    geburtsdatum: '1962-06-06',
    rvVerzicht: 'nein',
    ...more,
  });
const versorgungswerk = (more: Answers = {}) =>
  voll({ rentenart: 'versorgungswerkAlter', versorgungswerk: 'befreit', ...more });

const JOBS: readonly [string, Answers][] = [
  ['Freiwilligendienst', fsj()],
  ['Vor- oder Nachpraktikum', vorNach()],
  ['Vor- oder Nachpraktikum bis 325 €', vorNach('300.00')],
  ['Ausbildung', ausbildung()],
  ['Ausbildung bis 325 €', ausbildung('300.00')],
  ['außerbetriebliche Ausbildung', ausbildung('1100.00', { agAusserbetrieblich: true })],
  ['duales Studium', ausbildung('1500.00', { agBeschaeftigungsart: 'dualesStudium' })],
];

describe.each(JOBS)('%s', (_name, job) => {
  const late = {
    agUnterlagen: ['rvVerzicht'],
    agRvVerzichtEingang: '2026-08-20',
  };
  it('proposes only combinations DEÜV Anlage 16 allows', () => {
    for (const p of [
      voll(),
      pension(),
      versorgungswerk(),
      versorgungswerk({ geburtsdatum: '1963-01-01' }),
      frueh(),
      frueh({ versorgungswerk: 'befreit' }),
    ]) {
      for (const rvVerzicht of ['nein', 'ja', 'beratung']) {
        for (const more of [{}, late]) {
          const { pgr, bgr } = assess({ ...p, rvVerzicht }, known({ ...job, ...more }), form);
          [...(bgr?.value ?? '?')].forEach((digit, i) => {
            expect(ANLAGE_16[pgr?.value ?? '']?.[i], `${pgr?.value} · ${bgr?.value}`).toContain(
              digit,
            );
          });
        }
      }
    }
  });
});
