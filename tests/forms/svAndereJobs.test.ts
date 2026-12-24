// Other jobs that do not run on the first day of this one (audit 2026-12-24): only jobs held at the
// same time are added up (§ 8 Abs. 2 SGB IV; Rundschreiben Übergangsbereich 20.12.2022 Tz. 4.3.4).
// One that ends before counts for nothing; one that starts later counts from then on and asks for a
// check. Fictitious persons. Not legal advice.
import { derive } from '../../src/logic/derivations';
import { checkHints } from '../../src/logic/hints';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  before,
  employer,
  form,
  minijob,
  person,
  shortTerm,
  student,
  werkstudent,
  withBoth,
} from '../support/svRegeln';

const other = (jobArt: string, jobEntgeltMonat: string, more: Answers = {}): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs: [
    {
      rowId: 'r1',
      jobArbeitgeber: 'Betrieb',
      jobArt,
      jobSeit: '2025-01-01',
      jobEntgeltMonat,
      ...more,
    },
  ],
});
const endet = { jobBefristetBis: '2026-02-28' };
const beginntSpaeter = { jobSeit: '2026-06-01' };
const proposal = (p: Answers, a: Answers, of = form) => {
  const r = assess(p, a, of);
  return `${shownValue(r.pgr)} · ${shownValue(r.bgr)} · ${shownValue(r.uebergang)}`;
};
const versichert = (betrag: string) => employer({ agMonatsentgelt: betrag });
const privat = { krankenversicherung: 'privat', pkvBestand2002: 'nein', gkvLetzte5Jahre: 'ja' };
const hilfe = werkstudent({ agMonatsentgelt: '400.00', agVorlesungszeitStunden: '8.00' });

/** The values alone: some rules ask for a check next to any other job. */
const values = (p: Answers, a: Answers, of = form) => proposal(p, a, of).replaceAll(' (p)', '');

/** Person without the other job, that job, employer, the proposal at the start (01.03.2026). */
const ENDED: [string, Answers, Answers, Answers][] = [
  [
    'privat Versicherte unter der JAEG',
    person(privat),
    other('svpflichtig', '5000.00', endet),
    versichert('5000.00'),
  ],
  [
    'Werkstudent mit 18 Stunden',
    student(),
    other('svpflichtig', '900.00', { ...endet, jobStundenWoche: '18' }),
    werkstudent(),
  ],
  ['Minijob nach Minijob', person(), other('minijob', '500.00', endet), minijob()],
  ['Übergangsbereich', person(), other('svpflichtig', '1500.00', endet), versichert('1500.00')],
  ['nach einer Ausbildung', person(), other('ausbildung', '1100.00', endet), versichert('1800.00')],
  [
    'nach einer Aushilfe: kein Übergangsbereich durch sie',
    person(),
    other('kurzfristig', '1500.00', endet),
    versichert('550.00'),
  ],
];

describe('andere Beschäftigung, die vor dem Beginn endet', () => {
  it.each(ENDED)('%s: wie ohne sie', (_name, p, job, a) => {
    expect(values({ ...p, ...job }, a)).toBe(values(p, a));
    // The published versions read the same end date.
    expect(values({ ...p, ...job }, a, before)).toBe(values(p, a, before));
  });

  it('nennt sie, wo sie den Vorschlag ändern würde, und nur dort', () => {
    const [, p = {}, job, a = {}] = ENDED[3] ?? [];
    const detail = assess({ ...p, ...job }, a, form);
    expect(detail.uebergang?.detail.join(' ')).toContain('andere Beschäftigung bis 28.02.2026');
    expect(detail.pgr?.detail.join(' ')).not.toContain('28.02.2026');
  });

  it('zählt am ersten Tag noch laufende mit', () => {
    const running = other('svpflichtig', '1500.00', { jobBefristetBis: '2026-03-01' });
    expect(proposal(person(running), versichert('1500.00'))).toBe('101 · 1111 · 0');
  });

  it('gibt keinen Hinweis auf die Beitragsbemessungsgrenze', () => {
    const ids = (more: Answers) =>
      checkHints(
        withBoth(person(other('svpflichtig', '4000.00', more)), versichert('4000.00'), form),
        form.definition,
      ).map((hint) => hint.id);
    expect(ids({})).toContain('mehrfachUeberBbgMonatsentgelt');
    expect(ids(endet)).not.toContain('mehrfachUeberBbgMonatsentgelt');
  });

  it('zählt eine frühere laufende Aushilfe weiter für die Zeitgrenze', () => {
    const aushilfe = other('kurzfristig', '1500.00', {
      jobSeit: '2026-01-02',
      jobBefristetBis: '2026-02-28',
    });
    const a = shortTerm({
      agKurzfristigBis: '2026-05-15',
      agBefristetBis: '2026-05-15',
      agKurzfristigArbeitstage: '50',
    });
    expect(proposal(person(), a)).toMatch(/^110 /);
    expect(proposal(person(aushilfe), a)).toMatch(/^110 \(p\) /);
  });
});

describe('andere Beschäftigung, die erst nach dem Beginn anfängt', () => {
  it('ein Minijob bleibt bis dahin einer, mit Prüfung', () => {
    const p = person(other('minijob', '400.00', beginntSpaeter));
    const a = minijob({ agMonatsentgelt: '400.00' });
    expect(proposal(p, a)).toBe('109 (p) · 6100 (p) · 0 (p)');
    const detail = derive(withBoth(p, a, form), form.definition)[0]?.detail.join(' ');
    expect(detail).toContain('andere Beschäftigung ab 01.06.2026');
    expect(detail).toContain('„101“');
  });

  it('auch bei einem Werkstudenten', () => {
    const p = student(other('minijob', '400.00', { ...beginntSpaeter, jobStundenWoche: '8' }));
    expect(proposal(p, hilfe)).toMatch(/^109 \(p\) · 6100 \(p\)/);
  });

  it('ohne Vermerk, wo sie nichts ändert', () => {
    const p = person(other('minijob', '100.00', beginntSpaeter));
    const { pgr } = assess(p, minijob({ agMonatsentgelt: '400.00' }), form);
    expect(pgr?.value).toBe('109');
    expect(pgr?.detail.join(' ')).not.toContain('01.06.2026');
  });
});
