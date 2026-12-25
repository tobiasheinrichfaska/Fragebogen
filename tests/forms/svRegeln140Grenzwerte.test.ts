// Personalfragebogen 1.4.0, cases right at a limit and circumstances that meet (full audit 2026-12-25):
// the 70 working days after earlier Aushilfen of the year, pay between the Minijob limits of 2026 and
// 2027 next to an old-age pension, what lifts the pay above 2.000 €, hours a month at exactly a limit, a
// waiver of the freedom from the RV the person did not wish, a school internship from Monday to Friday.
// "(p)" = "bitte prüfen". Fictitious persons. Not legal advice.
import { derive, isRareCase } from '../../src/logic/derivations';
import { checkHints } from '../../src/logic/hints';
import { assess, shownValue, type Answers } from '../support/svCase';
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
  werkstudent,
  withBoth,
} from '../support/svRegeln';

const all = (p: Answers, a: Answers) =>
  `${proposals(p, a)} · ${shownValue(assess(p, a, form).uebergang)}`;
/** Everything the proposals say. */
const text = (p: Answers, a: Answers) => {
  const r = assess(p, a, form);
  return [r.pgr, r.bgr, r.uebergang].flatMap((d) => [d?.reason, ...(d?.detail ?? [])]).join('\n');
};
const rare = (p: Answers, a: Answers) => {
  const q = withBoth(p, a, form);
  return isRareCase(q, form.definition, derive(q, form.definition));
};
const message = (p: Answers, a: Answers, id: string) =>
  checkHints(withBoth(p, a, form), form.definition).find((hint) => hint.id === id)?.message ?? '';

/** Earlier jobs of the year: kind, from, until, working days, monthly pay. */
const earlier = (...rows: [string, string, string, string | null, string][]): Answers => ({
  vorbeschJahr: true,
  vorbeschaeftigungen: rows.map(([vbArt, vbVon, vbBis, vbArbeitstage, vbEntgeltMonat], i) => ({
    rowId: `r${String(i + 1)}`,
    vbArbeitgeber: `Hof ${String(i + 1)}`,
    vbArt,
    vbVon,
    vbBis,
    vbArbeitstage,
    vbEntgeltMonat,
  })),
});
const andererMinijob: Answers = {
  weitereBeschaeftigung: true,
  weitereJobs: [
    {
      rowId: 'r1',
      jobArbeitgeber: 'Betrieb',
      jobArt: 'minijob',
      jobEntgeltMonat: '400.00',
      jobSeit: '2025-01-01',
      jobRvBefreit: 'nein',
    },
  ],
};
const einmalig = (ezBetrag: string): Answers => ({
  agEinmalzahlungen: [
    { rowId: 'r1', ezArt: 'weihnachtsgeld', ezBetrag, ezMonat: '06', ezAnspruch: true },
  ],
});
const befristet = (bis: string): Answers => ({
  agBefristet: true,
  agBefristungsart: 'kalender',
  agBefristetBis: bis,
});

describe('three months after an earlier Aushilfe: also 70 working days (GfR B 2.3.1, 2.3.2)', () => {
  const januar = earlier(['kurzfristig', '2026-01-02', '2026-01-31', '20', '900.00']);
  const studentin = (more: Answers = {}) =>
    student({ artLautVereinbarung: 'werkstudent', ...januar, ...more });
  const job = (proWoche: string, more: Answers = {}): Answers => ({
    ...befristet('2026-05-31'),
    agArbeitszeitmodell: 'wechselnd',
    agArbeitstageProWoche: proWoche,
    agWochenstunden: '16.00',
    agVorlesungszeitStunden: '16.00',
    agMonatsentgelt: '1200.00',
    ...more,
  });

  it.each(['2.0', '3.0'])('asks for a check with %s days a week', (proWoche) => {
    expect(all(studentin(), werkstudent(job(proWoche)))).toBe('106 (p) · 0100 (p) · 1 (p)');
    expect(text(studentin(), werkstudent(job(proWoche)))).toMatch(
      /Rund (26|39) Arbeitstage bis zum 31\.05\.2026.*nicht berufsmäßig/s,
    );
  });

  it('and where the working time names no days', () => {
    const abruf = job('', {
      agArbeitszeitmodell: 'abruf',
      agAbrufWochenstunden: '16.00',
      agArbeitstageProWoche: null,
      agWochenstunden: null,
    });
    expect(proposals(studentin(), werkstudent(abruf))).toBe('106 (p) · 0100 (p)');
    expect(text(studentin(), werkstudent(abruf))).toContain('Wie viele Arbeitstage es werden');
  });

  it('not with five days a week, nor without the earlier Aushilfe', () => {
    expect(all(studentin(), werkstudent(job('5.0')))).toBe('106 · 0100 · 1');
    const ohne = student({ artLautVereinbarung: 'werkstudent', vorbeschJahr: false });
    expect(all(ohne, werkstudent(job('2.0')))).toBe('110 · 0000 · 0');
  });

  it('the same for a feste Stelle and an internship nobody prescribes', () => {
    const haushalt = person({ status: 'haushalt', ...januar });
    expect(proposals(haushalt, employer(job('2.0')))).toBe('101 (p) · 1111 (p)');
    const freiwillig = studentin({ artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig' });
    const zweiTage = praktikum({
      ...job('2.0'),
      agBefristet: false,
      agBefristetBis: null,
      agPraktikumBis: '2026-05-31',
    });
    expect(proposals(freiwillig, zweiTage)).toBe('106 (p) · 0100 (p)');
    expect(text(freiwillig, zweiTage)).toContain('Beide Zeitgrenzen gelten gleichwertig');
    expect(text(freiwillig, { ...zweiTage, agArbeitstageProWoche: '5.0' })).not.toContain(
      'Beide Zeitgrenzen gelten gleichwertig',
    );
  });

  it('70 working days already used up: no short-term job, whatever this one adds', () => {
    const verbraucht = studentin(
      earlier(
        ['kurzfristig', '2026-01-01', '2026-02-28', '38', '500.00'],
        ['kurzfristig', '2026-03-01', '2026-04-30', '38', '500.00'],
      ),
    );
    const sommer = job('3.0', {
      agBeschaeftigungsbeginn: '2026-07-06',
      agBefristetBis: '2026-08-31',
    });
    expect(all(verbraucht, werkstudent(sommer))).toBe('106 · 0100 · 1');
    // Below them it stays open, and the text says why.
    const offen = studentin(earlier(['kurzfristig', '2026-01-01', '2026-03-31', '38', '500.00']));
    expect(all(offen, werkstudent(sommer))).toBe('110 (p) · 0000 (p) · 0 (p)');
    expect(text(offen, werkstudent(sommer))).toContain(
      '146 Kalendertage, mindestens 38 Arbeitstage',
    );
    expect(text(offen, werkstudent(sommer))).toContain('sind es zusammen mehr als 70');
  });
});

describe('an old-age pension and a feste Stelle next to one Minijob', () => {
  const rentner = (more: Answers = {}) =>
    person({
      geburtsdatum: '1958-01-15',
      status: 'ruhestand',
      bezugRente: true,
      rentenart: 'altersvoll',
      renteSeit: '2024-02-01',
      rvVerzicht: 'nein',
      ...andererMinijob,
      ...more,
    });
  const frueh = rentner({ geburtsdatum: '1962-06-30', renteSeit: '2025-08-01', rvVerzicht: null });

  it.each<[string, Answers]>([
    ['603,01 €', { agMonatsentgelt: '603.01' }],
    ['620 €', { agMonatsentgelt: '620.00' }],
    ['600 € and a one-off payment', { agMonatsentgelt: '600.00', ...einmalig('600.00') }],
    [
      '620 € expected',
      { agEntgeltArt: 'stundenlohn', agStundenlohn: '15.00', agErwartetMonat: '620.00' },
    ],
  ])('is settled with %s: no Minijob by itself', (_name, pay) => {
    const job = employer({ agMonatsentgelt: null, agWochenstunden: '9.00', ...pay });
    expect(proposals(rentner(), job)).toBe('119 · 3321');
    expect(proposals(frueh, job)).toBe('120 · 3111');
    expect(rare(rentner(), job)).toBe(false);
  });

  it('is to be checked where only the two together exceed the limit, or as a Minijob', () => {
    const klein = employer({ agMonatsentgelt: '500.00' });
    expect(proposals(rentner(), klein)).toMatch(/^119 \(p\)/);
    expect(proposals(frueh, klein)).toMatch(/^120 \(p\)/);
    expect(text(rentner(), klein)).toContain('mit den anderen Beschäftigungen zusammengerechnet');
    expect(proposals(rentner(), minijob({ agMonatsentgelt: '620.00' }))).toMatch(/^119 \(p\)/);
  });
});

describe('pay that lies below 2.000 € only without what is agreed besides', () => {
  const zulage = { agWeitereBezuege: 'Schichtzulage 300,00 € im Monat' };
  const wagen = { agSachbezuege: [{ rowId: 'r1', sbArt: 'dienstwagen' }] };
  const HINT = 'weitereBezuegeImUebergangsbereich';

  it.each<[string, Answers]>([
    ['a regular allowance', zulage],
    ['a company car', wagen],
  ])('names %s', (_name, more) => {
    expect(hints(person(), employer({ agMonatsentgelt: '1900.00', ...more }))).toContain(HINT);
  });

  it('only in the Übergangsbereich, and only with such an agreement', () => {
    expect(hints(person(), employer({ agMonatsentgelt: '1900.00' }))).not.toContain(HINT);
    expect(hints(person(), employer({ agMonatsentgelt: '2100.00', ...zulage }))).not.toContain(
      HINT,
    );
    // Next to a training there are no rules of the Übergangsbereich at all.
    const azubi = person({ status: 'ausbildungAnderswo' });
    expect(hints(azubi, employer({ agMonatsentgelt: '1900.00', ...zulage }))).not.toContain(HINT);
    const mini = hints(person(), minijob(zulage));
    expect(mini).toContain('weitereBezuegeImMinijob');
    expect(mini).not.toContain(HINT);
  });

  const vl = (agVwlArbeitgeber: string): Answers => ({ agVwl: true, agVwlArbeitgeber });
  it('counts one-off payments of a short job and the share of the VL together', () => {
    const p = person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' });
    const halbesJahr = { ...befristet('2026-08-31'), agMonatsentgelt: '570.00' };
    const mini = minijob({ ...halbesJahr, ...einmalig('160.00'), ...vl('6.65') });
    expect(all(p, mini)).toBe('109 (p) · 6100 (p) · 0 (p)');
    expect(text(p, mini)).toMatch(
      /die Einmalzahlungen mit Anspruch, .*\(6 Monate, .* und der Arbeitgeberanteil .*\(6,65 € im Monat.*erst zusammen führen sie zu „101“/,
    );
    expect(all(p, minijob({ ...halbesJahr, ...einmalig('160.00') }))).toBe('109 · 6100 · 0');
    expect(all(p, minijob({ ...halbesJahr, ...vl('6.65') }))).toBe('109 · 6100 · 0');
    const stelle = employer({
      ...befristet('2026-08-31'),
      agMonatsentgelt: '1900.00',
      ...einmalig('600.00'),
      ...vl('26.59'),
    });
    expect(all(person(), stelle)).toBe('101 · 1111 · 1 (p)');
  });
});

describe('hours a month or a year whose pay is exactly the limit', () => {
  const stunden = (agStundenlohn: string, agErwartetMonat: string, more: Answers): Answers => ({
    agEntgeltArt: 'stundenlohn',
    agMonatsentgelt: null,
    agStundenlohn,
    agErwartetMonat,
    agWochenstunden: null,
    ...more,
  });
  const monat = (agMonatsstunden: string) => ({
    agArbeitszeitmodell: 'monatsstunden',
    agMonatsstunden,
  });
  const UEBERGANG = 'entgeltAnspruchUeberUebergangsbereich';
  const MINIJOB = 'minijobAnspruchUeberGrenze';

  it('give no claim above 2.000 €', () => {
    const genau = employer(stunden('20.00', '2000.00', monat('100.00')));
    expect(hints(person(), genau)).not.toContain(UEBERGANG);
    const mehr = employer(stunden('20.00', '2000.00', monat('100.50')));
    expect(hints(person(), mehr)).toContain(UEBERGANG);
  });

  it.each<[string, string, Answers]>([
    ['15.00', '603.00', monat('40.20')],
    ['14.00', '602.98', monat('43.07')],
    ['15.00', '603.00', { agArbeitszeitmodell: 'jahresarbeitszeit', agJahresstunden: '482.40' }],
  ])('nor above the Minijob limit: %s €, %s €', (lohn, erwartet, zeit) => {
    expect(hints(person(), minijob(stunden(lohn, erwartet, zeit)))).not.toContain(MINIJOB);
  });

  it('but above it', () => {
    const mehr = minijob(stunden('15.00', '603.00', monat('40.50')));
    expect(hints(person(), mehr)).toContain(MINIJOB);
  });
});

describe('after the Regelaltersgrenze: the waiver on paper and the Minijob', () => {
  const rentner = (rvVerzicht: string, more: Answers = {}) =>
    person({
      geburtsdatum: '1958-01-15',
      status: 'ruhestand',
      bezugRente: true,
      rentenart: 'altersvoll',
      renteSeit: '2024-02-01',
      rvVerzicht,
      ...more,
    });
  const papier = { agUnterlagen: ['rvVerzicht'], agRvVerzichtEingang: '2026-02-20' };
  /** The employer fills in first; only then the paper can be ticked against the person's „Nein“. */
  const beide = (p: Answers, a: Answers) => {
    const q = withBoth(rentner('ja', p), a, form);
    const part = q.parts['person']?.at(-1);
    if (!part) throw new Error('no part');
    const data = { ...part.data, rvVerzicht: 'nein' };
    return { ...q, parts: { ...q.parts, person: [{ ...part, data }] } };
  };

  it.each<[string, Answers, Answers]>([
    ['a feste Stelle', {}, employer(papier)],
    ['a Minijob', { artLautVereinbarung: 'minijob' }, minijob(papier)],
  ])('a waiver against the person’s „Nein“ is named and rare: %s', (_name, p, a) => {
    const q = beide(p, a);
    expect(checkHints(q, form.definition).map(({ id }) => id)).toContain('verzichtOhneWunsch');
    expect(isRareCase(q, form.definition, derive(q, form.definition))).toBe(true);
  });

  it('neither without the paper nor with the wish', () => {
    expect(hints(rentner('nein'), employer())).not.toContain('verzichtOhneWunsch');
    expect(rare(rentner('nein'), employer())).toBe(false);
    expect(hints(rentner('ja'), employer(papier))).not.toContain('verzichtOhneWunsch');
  });

  it('the hint on the pension leaves the Minijob free of the AV at any age', () => {
    const mini = rentner('nein', { artLautVereinbarung: 'minijob' });
    expect(message(mini, minijob(), 'vollrenteOderPension')).toMatch(
      /Arbeitgeberanteile weiter an \(.*im Minijob nur der Pauschalbeitrag zur Rentenversicherung/,
    );
  });
});

describe('a school internship from Monday to Friday', () => {
  const schuelerin = (schulart: string) =>
    person({
      geburtsdatum: '2011-03-03',
      status: 'schueler',
      schulart,
      artLautVereinbarung: 'praktikum',
      praktikumArt: 'pflicht',
    });
  const woche = (agPraktikumArt: string) =>
    praktikum({
      agBeschaeftigungsbeginn: '2026-06-01',
      agPraktikumBis: '2026-06-05',
      agPraktikumArt,
      agMonatsentgelt: '0.00',
    });

  it.each([
    ['pflichtVorNach', '105 (p)'],
    ['pflichtStudium', '190 (p)'],
  ])('is not excluded as unständig: %s', (art, pgr) => {
    expect(exclusions(schuelerin('allgemein'), woche(art))).toEqual([]);
    expect(proposals(schuelerin('allgemein'), woche(art))).toContain(pgr);
    expect(text(schuelerin('allgemein'), woche(art))).toContain('Schülerpraktikum');
    // At a berufliche Schule it is as a rule a Zwischenpraktikum, 190 (net of 2026-12-25): asked, not refused.
    expect(exclusions(schuelerin('beruflich'), woche(art))).toEqual([]);
    expect(proposals(schuelerin('beruflich'), woche(art))).toContain(pgr);
    expect(text(schuelerin('beruflich'), woche(art))).toContain('190 · 0000');
  });

  it('nor one of an enrolled student, but still one after a Kolleg or the school', () => {
    const vorNach = woche('pflichtVorNach');
    const eingeschrieben = student({ artLautVereinbarung: 'praktikum', praktikumArt: 'pflicht' });
    expect(exclusions(eingeschrieben, vorNach)).toEqual([]);
    expect(text(eingeschrieben, vorNach)).toContain('190 · 0000');
    expect(exclusions(schuelerin('kolleg'), vorNach)).toEqual(['unstaendig']);
  });
});

// Kept from before: an Aushilfe states its working days, so nothing is open there.
it('an Aushilfe with its working days stays decided', () => {
  const p = person({
    status: 'haushalt',
    artLautVereinbarung: 'aushilfe',
    ...earlier(['kurzfristig', '2026-01-02', '2026-01-31', '20', '900.00']),
  });
  const a = shortTerm({
    agKurzfristigBis: '2026-05-31',
    agKurzfristigArbeitstage: '26',
    ...befristet('2026-05-31'),
  });
  expect(all(p, a)).toBe('110 · 0000 · 0');
});
