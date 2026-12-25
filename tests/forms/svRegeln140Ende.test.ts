// Personalfragebogen 1.4.0: a training elsewhere that is at rest, studies that end before the job
// begins, Grundsicherungsgeld of a person waiting for a place at a university, a fixed term tied to a
// purpose, and a job of a few days that may be berufsmäßig (audit 2026-12-25).
// "(p)" = "bitte prüfen". Fictitious persons. Not legal advice.
import { fieldsById, fieldStates } from '../../src/logic/form';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  employer,
  form,
  hints,
  minijob,
  person,
  praktikum,
  proposals,
  shortTerm,
  student,
  werkstudent,
} from '../support/svRegeln';

const all = (p: Answers, a: Answers) =>
  `${proposals(p, a)} · ${shownValue(assess(p, a, form).uebergang)}`;
/** Everything the proposals say. */
const text = (p: Answers, a: Answers) => {
  const r = assess(p, a, form);
  return [r.pgr, r.bgr, r.uebergang].flatMap((d) => [d?.reason, ...(d?.detail ?? [])]).join('\n');
};
const asked = (answers: Record<string, string | boolean>, id: string) =>
  fieldStates(form.definition, 'person', answers).get(id)?.visible === true;
/** An Aushilfe of 40 working days in two months. */
const aushilfeJob = (more: Answers = {}) =>
  shortTerm({
    agKurzfristigBis: '2026-04-30',
    agBefristetBis: '2026-04-30',
    agKurzfristigArbeitstage: '40',
    ...more,
  });
const aushilfe = (more: Answers = {}) =>
  person({ artLautVereinbarung: 'aushilfe', vorbeschJahr: false, ...more });

describe('a training with another employer that is at rest', () => {
  const azubi = { status: 'ausbildungAnderswo' };
  const elternzeit = { elternzeitAnderswo: true, elternzeitBis: '2026-12-31' };
  const unbezahlt = { ruhendeBeschaeftigung: 'unbezahlterUrlaub' };

  it('is asked for like any other job (§ 20 Abs. 1 S. 1 BEEG)', () => {
    expect(asked(azubi, 'elternzeitAnderswo')).toBe(true);
    const next = { ...azubi, elternzeitAnderswo: false, artLautVereinbarung: 'aushilfe' };
    expect(asked(next, 'ruhendeBeschaeftigung')).toBe(true);
    expect(asked({ ...next, status: 'student' }, 'ruhendeBeschaeftigung')).toBe(false);
  });

  it.each<[string, Answers]>([
    ['Elternzeit', elternzeit],
    ['unbezahlter Urlaub', unbezahlt],
  ])('makes an Aushilfe berufsmäßig: %s', (_case, rest) => {
    const trainee = aushilfe({ ...azubi, ...rest });
    expect(proposals(trainee, aushilfeJob())).toBe('101 (p) · 3111 (p)');
    expect(proposals(aushilfe(rest), aushilfeJob())).toBe('101 (p) · 3111 (p)');
    // Whether the rules of the Übergangsbereich stay excluded next to it is left open.
    expect(shownValue(assess(trainee, aushilfeJob(), form).uebergang)).toBe('0 (p)');
    expect(text(trainee, aushilfeJob())).toContain('Die Ausbildung ruht');
  });

  it('changes nothing for a training that goes on', () => {
    const trainee = aushilfe({ ...azubi, ruhendeBeschaeftigung: 'nein' });
    expect(all(trainee, aushilfeJob())).toBe('110 · 0000 · 0');
    expect(shownValue(assess(person(azubi), employer(), form).uebergang)).toBe('0');
  });

  // Next to a main job in parental leave the Minijobs are added up among themselves, so the first of
  // them is not the only free one (GfR 2026 B 2.2.2.4).
  it('is no main job next to several Minijobs', () => {
    const second: Answers = {
      weitereBeschaeftigung: true,
      weitereJobs: [
        { rowId: 'r1', jobArt: 'minijob', jobEntgeltMonat: '100.00', jobSeit: '2025-05-01' },
      ],
    };
    for (const job of [minijob(), werkstudent({ agMonatsentgelt: '400.00' })]) {
      const [trainee, employee] = [{ ...azubi, ...elternzeit }, elternzeit].map((more) =>
        person({ ...more, ...second }),
      );
      expect(proposals(trainee ?? {}, job)).toBe(proposals(employee ?? {}, job));
      expect(text(trainee ?? {}, job)).not.toContain('Hauptbeschäftigung: Daneben');
      expect(text(person({ ...azubi, ...second }), job)).toContain('Hauptbeschäftigung: Daneben');
    }
  });
});

// Tz. A 1.2.2 a of the Rundschreiben: the studies end with the month in which the person was told the
// overall result officially in writing.
describe('studies that end before the first working day', () => {
  const ends = (month: string | null) => student({ studienendeErwartet: month });
  it.each<[string, string | null, boolean]>([
    ['der Monat davor', '2026-02', true],
    ['derselbe Monat', '2026-03', false],
    ['später', '2027-09', false],
    ['ohne Angabe', null, false],
  ])('%s', (_case, month, named) => {
    expect(hints(ends(month), werkstudent()).includes('studiumVorBeginnBeendet')).toBe(named);
    expect(proposals(ends(month), werkstudent())).toBe(proposals(student(), werkstudent()));
  });

  it('is not named for anyone else', () => {
    expect(hints(person({ studienendeErwartet: '2026-02' }), employer())).not.toContain(
      'studiumVorBeginnBeendet',
    );
  });
});

describe('a person waiting for a place at a university', () => {
  const bewerber = (more: Answers = {}) =>
    aushilfe({ status: 'studienbewerber', geburtsdatum: '2006-05-17', ...more });

  it('is asked about Grundsicherungsgeld (GfR 2026 B 2.3.3.5)', () => {
    expect(asked({ status: 'studienbewerber' }, 'grundsicherung')).toBe(true);
    expect(fieldsById(form.definition).get('grundsicherung')?.because).not.toContain(
      'Studienbewerber',
    );
  });

  it('exercises an Aushilfe berufsmäßig with it', () => {
    expect(proposals(bewerber({ grundsicherung: true }), aushilfeJob())).toBe('101 (p) · 3111 (p)');
    expect(proposals(bewerber(), aushilfeJob())).toBe('110 · 0000');
  });
});

// Short-term only where the end within the limit is foreseeable from the start (GfR 2026 B 2.3,
// example 38: a stand-in for a holiday is, one for an illness of unknown length is not).
describe('a fixed term tied to a purpose', () => {
  const zweck = { agBefristet: true, agBefristungsart: 'zweck' };
  const kalender = { agBefristet: true, agBefristungsart: 'kalender' };
  const bis = { agBefristetBis: '2026-04-30', agKurzfristigArbeitstage: '40' };
  it.each<[string, Answers, Answers, string]>([
    ['Aushilfe', aushilfe(), aushilfeJob(), '110 · 0000'],
    [
      'Aushilfe, arbeitslos bis zur Grenze',
      aushilfe({ status: 'arbeitslos', leistungArbeitslos: 'arbeitslosengeld' }),
      aushilfeJob({ agMonatsentgelt: '500.00' }),
      '110 · 0000',
    ],
    ['Werkstudent', student(), werkstudent(bis), '110 · 0000'],
    [
      'Werkstudent im Urlaubssemester bis zur Grenze',
      student({ urlaubssemester: true }),
      werkstudent({ ...bis, agMonatsentgelt: '500.00' }),
      '110 · 0000',
    ],
    [
      'freiwilliges Praktikum',
      student(),
      praktikum({ ...bis, agPraktikumBis: '2026-04-30' }),
      '110 · 0000',
    ],
    [
      'freiwilliges Praktikum im Urlaubssemester bis zur Grenze',
      student({ urlaubssemester: true }),
      praktikum({ ...bis, agPraktikumBis: '2026-04-30', agMonatsentgelt: '500.00' }),
      '110 · 0000',
    ],
  ])('%s', (_case, p, a, proposed) => {
    const main = p.status === 'arbeitnehmer' ? { ...p, ...mainJob } : p;
    expect(proposals(main, { ...a, ...kalender })).toBe(proposed);
    expect(proposals(main, { ...a, ...zweck })).toBe('110 (p) · 0000 (p)');
    expect(text(main, { ...a, ...zweck })).toContain('Zweckbefristet');
    expect(text(main, { ...a, ...kalender })).not.toContain('Zweckbefristet');
  });

  it('says nothing where the job is not short-term anyway', () => {
    const p = aushilfe({ status: 'arbeitslos', leistungArbeitslos: 'arbeitslosengeld' });
    expect(proposals(p, aushilfeJob(zweck))).toBe('101 (p) · 3111 (p)');
    expect(text(p, aushilfeJob(zweck))).not.toContain('Zweckbefristet');
    const long = { ...zweck, agBefristetBis: '2026-12-31', agKurzfristigArbeitstage: '200' };
    expect(text(student(), werkstudent(long))).not.toContain('Zweckbefristet');
  });

  it('is named where an insured job may be short-term instead', () => {
    expect(text(person(mainJob), employer({ ...zweck, ...bis }))).toContain('Zweckbefristung');
  });
});

const mainJob: Answers = {
  weitereBeschaeftigung: true,
  weitereJobs: [
    { rowId: 'r1', jobArt: 'svpflichtig', jobEntgeltMonat: '3000.00', jobSeit: '2020-01-01' },
  ],
};
