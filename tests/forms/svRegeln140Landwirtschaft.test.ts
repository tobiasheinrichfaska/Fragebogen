// Personalfragebogen 1.4.0, people around a farm (audit 2026-12-25): the pension of the landwirtschaftliche
// Alterskasse, which is none of the gesetzliche Rentenversicherung, and relatives of the farmer
// (Personengruppe 112). "(p)" = "bitte prüfen". Fictitious persons. Not legal advice.
import { assess, type Answers } from '../support/svCase';
import {
  employer,
  exclusions,
  form,
  hints,
  minijob,
  person,
  praktikum,
  proposals,
  shortTerm,
  student,
  training,
  werkstudent,
} from '../support/svRegeln';

const text = (p: Answers, a: Answers) => {
  const r = assess(p, a, form);
  return [r.pgr, r.bgr].flatMap((d) => [d?.reason, ...(d?.detail ?? [])]).join('\n');
};

describe('a pension of the landwirtschaftliche Alterskasse (Alterssicherung der Landwirte)', () => {
  const rentner = (more: Answers = {}) =>
    person({
      status: 'ruhestand',
      geburtsdatum: '1958-05-17',
      bezugPension: false,
      bezugRente: true,
      rentenart: 'alterskasse',
      renteSeit: '2024-04-01',
      rvNieVersichert: 'nein',
      ...more,
    });
  const jung = { geburtsdatum: '1980-05-17', rvNieVersichert: null };

  it('after the Regelaltersgrenze: KV 1, the freedom from the RV to be checked', () => {
    // § 50 Abs. 1 S. 1 Nr. 1 SGB V and DEÜV Anlage 2 (119) name the gesetzliche Rentenversicherung only.
    expect(proposals(rentner(), employer())).toBe('101 · 1121 (p)');
    expect(text(rentner(), employer())).toMatch(/Alterskasse.*dann 3, im Minijob 5/);
    const wenig = rentner({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' });
    expect(proposals(wenig, minijob())).toBe('109 · 6100 (p)');
  });

  it('leaves nothing to check where the RV is settled without it', () => {
    expect(proposals(rentner({ rvNieVersichert: 'nieVersichert' }), employer())).toBe('101 · 1321');
    expect(proposals(rentner({ versorgungswerk: 'befreit' }), employer())).toBe('101 · 1021');
    expect(proposals(rentner(jung), employer())).toBe('101 · 1111');
  });

  it('does not free from the AV like a Rente wegen voller Erwerbsminderung (§ 28 Abs. 1 Nr. 3 SGB III)', () => {
    expect(proposals(rentner({ ...jung, rentenart: 'emVoll' }), employer())).toBe('101 · 3101');
    expect(proposals(rentner(jung), minijob())).toMatch(/^109 · 6100/);
  });
});

describe('relatives of the farmer (Personengruppe 112, DEÜV Anlage 2)', () => {
  const EXCLUDED = 'familieLandwirtschaft';
  const HINT = 'familieLandwirtschaftMoeglich';
  const hof = { agLandwirtschaft: true, agFamilieLandwirtschaft: true };
  const ernte = (more: Answers = {}) =>
    shortTerm({
      agBeschaeftigungsbeginn: '2026-07-01',
      agKurzfristigBis: '2026-08-31',
      agBefristetBis: '2026-08-31',
      agKurzfristigArbeitstage: '40',
      ...more,
    });

  it('a Minijob or a harvest Aushilfe is not stopped, a hint names 112', () => {
    const helfer = student({ artLautVereinbarung: 'aushilfe', vorbeschJahr: false });
    for (const [p, job, keys] of [
      [student(), minijob, '109 · 6100'],
      [helfer, ernte, '110 · 0000'],
    ] as const) {
      expect(exclusions(p, job(hof))).toEqual([]);
      expect(proposals(p, job(hof))).toBe(keys);
      expect(hints(p, job(hof))).toContain(HINT);
      expect(hints(p, job({ ...hof, agFamilieLandwirtschaft: false }))).not.toContain(HINT);
    }
    expect(hints(person(), employer({ ...hof, agBeschaeftigungsart: 'pruefen' }))).toContain(HINT);
  });

  it('every other kind of job stays a special case', () => {
    for (const job of [employer, training, praktikum, werkstudent]) {
      expect(exclusions(person(), job(hof))).toContain(EXCLUDED);
      expect(hints(person(), job(hof))).not.toContain(HINT);
    }
    expect(exclusions(person(), hof)).toEqual([]);
  });

  it('asks for the spouse too, who is no relative of the farmer', () => {
    const question = 'agFamilieLandwirtschaft';
    const field = form.definition.sections.flatMap((s) => s.fields).find((f) => f.id === question);
    expect(field?.question).toContain('verheiratet');
  });

  it('points to 112 in forestry and mixed businesses, which answer „Nein“ to the farm', () => {
    const id = 'familieForstwirtschaftMoeglich';
    for (const agBeziehung of ['ehegatte', 'abkoemmling']) {
      const job = employer({ agLandwirtschaft: false, agBeziehung });
      expect(proposals(person(), job)).toBe('101 · 1111');
      expect(hints(person(), job)).toContain(id);
      expect(hints(person(), { ...job, agMonatsentgelt: '500.00' })).not.toContain(id);
      expect(hints(person(), minijob({ agLandwirtschaft: false, agBeziehung }))).not.toContain(id);
    }
    expect(hints(person(), employer({ ...hof, agBeziehung: 'abkoemmling' }))).not.toContain(id);
    expect(hints(person(), employer({ agBeziehung: 'keine' }))).not.toContain(id);
    expect(hints(person(), employer({ agBeziehung: 'ggf' }))).not.toContain(id);
  });
});
