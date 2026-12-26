// Safety net for the social-security proposals of the Personalfragebogen 1.5.0 around studies, training and
// short-term work: thousands of invented cases against a reference calculator written from the legal texts
// (`svAusbildungRechner.ts`). Every case has to end with the right key or with a message that names the doubt.
//
// NETZ=weit draws a wider grid, in parts: NETZ_TEIL=1, 2, … A deviation is a defect of the app or of the
// calculator; it is settled there, never listed here as accepted.
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { formVersion } from '../support/formFiles';
import { beantwortet, fragebogen, hinweise, vorschlag, type AppErgebnis } from './svAusbildungApp';
import { faelle, GRUPPEN, type Gruppe } from './svAusbildungFaelle';
import {
  geringfuegigkeitsgrenze,
  GERINGVERDIENERGRENZE,
  kalendertage,
  letzterTag,
  urteil,
  type Fall,
  type Schluessel,
  type Urteil,
} from './svAusbildungRechner';

const form: RegisteredForm = formVersion('personalfragebogen', '1.5.0');
const WEIT = process.env.NETZ === 'weit';
const TEIL = Number(process.env.NETZ_TEIL ?? '1');
const SAAT = WEIT ? 100 + TEIL : 1;
const ANZAHL: Record<Gruppe, number> = {
  aushilfe: 500,
  werkstudent: 500,
  semesterferien: 300,
  praktikum: 200,
  pflichtpraktikum: 100,
  schulpraktikum: 30,
  ausbildung: 100,
  minijobUndFesteStelle: 200,
};

interface Abweichung {
  was: string;
  zeile: string;
  fall: Fall;
}

const alsText = ({ pgr, bgr, uebergang }: Schluessel | AppErgebnis) =>
  `${pgr} · ${bgr} · ÜB ${uebergang}`;

/**
 * Which part of the app's keys differs from a right key without saying so itself: a „prüfen“ of its own whose
 * reason names the right Personengruppe where that is another one, or a check hint that names it.
 */
function verschwiegen(
  app: AppErgebnis,
  wert: Schluessel,
  hinweise: () => readonly string[],
): string | undefined {
  const { pgr, ziffern, uebergang } = app.zweifel;
  if (wert.pgr !== app.pgr) {
    if (pgr === undefined) return 'Personengruppe ohne Meldung';
    const nennt = new RegExp(`\\b${wert.pgr}\\b`);
    if (!nennt.test(pgr) && !hinweise().some((text) => nennt.test(text))) {
      return 'Meldung nennt die andere Personengruppe nicht';
    }
  }
  // „Personengruppe 110, Beitragsgruppen 0000, kein Übergangsbereich“ names the whole key at once.
  if (
    pgr?.includes(`Beitragsgruppen ${wert.bgr}, kein Übergangsbereich`) &&
    wert.uebergang === '0'
  ) {
    return undefined;
  }
  const ziffer = [...wert.bgr].findIndex((z, i) => z !== app.bgr[i] && ziffern[i] === undefined);
  if (ziffer >= 0) return `Beitragsgruppe ${['KV', 'RV', 'AV', 'PV'][ziffer] ?? ''} ohne Meldung`;
  return wert.uebergang !== app.uebergang && uebergang === undefined
    ? 'Übergangsbereich ohne Meldung'
    : undefined;
}

/** What the rule is hurt by; undefined where the case ends right or with its message. */
function verstoss(
  fall: Fall,
  app: AppErgebnis,
  soll: Urteil,
  hinweise: () => readonly { id: string; text: string }[],
): string | undefined {
  const texte = () => hinweise().map(({ text }) => text);
  if (fall.artLautPerson !== undefined && !hinweise().some(({ id }) => id === 'artWeichtAb')) {
    return 'verschiedene Arten der Beschäftigung ohne Hinweis';
  }
  const gesperrt = app.gesperrt.some((id) => id.startsWith('unstaendig'));
  if (soll.unstaendig === true || (soll.unstaendig === 'moeglich' && gesperrt)) {
    return gesperrt ? undefined : 'unständig, aber nicht gesperrt';
  }
  if (app.gesperrt.length > 0) return `gesperrt: ${app.gesperrt.join(', ')}`;
  if (app.selten && soll.gewoehnlich === 'ja') return 'gewöhnlicher Fall mit Seltenheits-Marke';
  if (!app.selten && soll.gewoehnlich === 'nein') return 'seltener Fall ohne Marke';

  const { pgr, ziffern, uebergang } = app.zweifel;
  const geprueft = pgr !== undefined || uebergang !== undefined || ziffern.some(Boolean);
  const gleich = (wert: Schluessel) => alsText(wert) === alsText(app);
  const andere = soll.richtig.filter((wert) => !gleich(wert));
  // The mark is the message of a rare case (the owner, 2026-12-25), also where its answers leave the key open.
  // Still, a wrong key there must not stand without a „prüfen“ of its own.
  if (app.selten) {
    return geprueft || andere.length < soll.richtig.length
      ? undefined
      : 'selten: falscher Schlüssel nur mit der Marke';
  }
  if (andere.length < soll.richtig.length) {
    if (soll.offen === undefined) {
      return geprueft && soll.pruefenErlaubt === undefined
        ? 'gering: „prüfen“, obwohl die Angaben den Schlüssel klären'
        : undefined;
    }
    // One of the other keys has to be named, in every part it changes.
    const gruende = andere.map((wert) => verschwiegen(app, wert, texte));
    return gruende.includes(undefined)
      ? undefined
      : `offen (${soll.offen}): ${gruende[0] ?? 'ohne Meldung'}`;
  }
  const gruende = andere.map((wert) => verschwiegen(app, wert, texte));
  if (!gruende.includes(undefined)) return `falscher Schlüssel: ${gruende[0] ?? ''}`;
  return soll.offen === undefined && !soll.mitPruefen?.some(gleich)
    ? 'gering: falscher Schlüssel mit „prüfen“, obwohl die Angaben ihn klären'
    : undefined;
}

/** The deviations of a group, one line per kind with their number and the smallest case. */
function bericht(abweichungen: readonly Abweichung[]): string[] {
  const nachArt = new Map<string, Abweichung[]>();
  for (const eine of abweichungen) nachArt.set(eine.was, [...(nachArt.get(eine.was) ?? []), eine]);
  const laenge = ({ fall }: Abweichung) => JSON.stringify(fall).length;
  return [...nachArt].map(([was, alle]) => {
    const kleinste = alle.reduce((a, b) => (laenge(b) < laenge(a) ? b : a));
    return `${String(alle.length)}× ${was}, z. B. ${kleinste.zeile}: ${JSON.stringify(kleinste.fall)}`;
  });
}

describe('the reference calculator itself', () => {
  it.each([
    ['Beispiel 40', '2026-08-01', '2026-09-20', 50],
    ['Beispiel 43a', '2026-05-02', '2026-07-08', 68],
    ['Beispiel 44 a', '2026-05-02', '2026-06-28', 57],
    ['Beispiel 44 b', '2026-08-03', '2026-09-30', 59],
    ['Beispiel 48 a', '2026-03-02', '2026-06-15', 105],
    ['Beispiel 48 b', '2026-08-13', '2026-09-20', 38],
    ['Beispiel 49 a', '2026-01-12', '2026-02-10', 30],
  ])('counts the calendar days of the Geringfügigkeits-Richtlinien, %s', (_, von, bis, tage) => {
    expect(kalendertage(von, bis)).toBe(tage);
  });

  it.each([
    ['2026-07-01', '2026-09-30'],
    ['2026-07-16', '2026-10-15'],
    ['2026-11-30', '2027-02-28'],
    ['2026-12-01', '2027-02-28'],
  ])('ends three months from %s on %s (§§ 187, 188 BGB)', (von, bis) => {
    expect(letzterTag(von, 3)).toBe(bis);
  });

  const sechsTage = { modell: 'festeTage', wochentage: [0, 1, 2, 3, 4, 5] } as const;
  const aushilfe = {
    person: 'haushalt',
    art: 'aushilfe',
    zeit: sechsTage,
    wochenstunden: 40,
  } as const;
  const kurz = { art: 'kurzfristig', entgelt: 120_000 } as const;
  it.each<[string, Fall, string]>([
    [
      'Beispiel 37: 15.11. bis 15.03., 88 Arbeitstage',
      { ...aushilfe, von: '2026-11-15', bis: '2027-03-15', arbeitstage: 88, entgelt: 150_000 },
      '101 · 1111 · ÜB 1',
    ],
    [
      'Beispiel 38 a: drei Monate mit 78 Arbeitstagen',
      { ...aushilfe, von: '2026-05-01', bis: '2026-07-31', arbeitstage: 78, entgelt: 180_000 },
      '110 · 0000 · ÜB 0',
    ],
    [
      'Beispiel 39: neben der Hauptbeschäftigung',
      {
        ...aushilfe,
        person: 'arbeitnehmer',
        von: '2026-07-01',
        bis: '2026-09-30',
        arbeitstage: 78,
        entgelt: 80_000,
        neben: { art: 'svpflichtig', entgelt: 230_000, wochenstunden: 38 },
      },
      '110 · 0000 · ÜB 0',
    ],
    [
      'Beispiel 40: 102 Kalendertage und 85 Arbeitstage zusammen',
      {
        ...aushilfe,
        person: 'arbeitnehmer',
        von: '2026-08-01',
        bis: '2026-09-20',
        arbeitstage: 42,
        entgelt: 85_000,
        neben: { art: 'svpflichtig', entgelt: 220_000, wochenstunden: 38 },
        frueher: [
          { ...kurz, von: '2026-01-10', bis: '2026-01-31', tage: 18 },
          { ...kurz, von: '2026-04-01', bis: '2026-04-30', tage: 25 },
        ],
      },
      '101 · 1111 · ÜB 0',
    ],
    [
      'Beispiel 43b: Landwirtschaft, 108 Kalendertage, aber 88 Arbeitstage',
      {
        ...aushilfe,
        landwirtschaft: true,
        von: '2026-07-02',
        bis: '2026-09-08',
        arbeitstage: 58,
        entgelt: 150_000,
        frueher: [
          { ...kurz, von: '2026-01-02', bis: '2026-01-25', tage: 17 },
          { ...kurz, von: '2026-03-31', bis: '2026-04-15', tage: 13 },
        ],
      },
      '110 · 0000 · ÜB 0',
    ],
    [
      'Beispiel 44 b: Zeitgrenze überschritten, aber geringfügig entlohnt',
      {
        ...aushilfe,
        von: '2026-08-03',
        bis: '2026-09-30',
        arbeitstage: 50,
        entgelt: 60_000,
        frueher: [{ ...kurz, von: '2026-05-02', bis: '2026-06-28', tage: 49 }],
      },
      '109 · 6100 · ÜB 0',
    ],
    [
      'Beispiel 46: über den Jahreswechsel nach drei Monaten im Sommer',
      {
        ...aushilfe,
        von: '2026-12-01',
        bis: '2027-02-28',
        arbeitstage: 75,
        entgelt: 120_000,
        frueher: [{ ...kurz, von: '2026-06-01', bis: '2026-08-31', tage: 78 }],
      },
      '101 · 1111 · ÜB 1',
    ],
    [
      'Beispiel 47: dasselbe nach zwei Monaten',
      {
        ...aushilfe,
        von: '2026-12-01',
        bis: '2027-02-28',
        arbeitstage: 75,
        entgelt: 120_000,
        frueher: [{ ...kurz, von: '2026-07-01', bis: '2026-08-31', tage: 53 }],
      },
      '110 · 0000 · ÜB 0',
    ],
  ])('gives the key of the Geringfügigkeits-Richtlinien, %s', (_, fall, schluessel) => {
    expect(urteil(fall).richtig.map(alsText)).toEqual([schluessel]);
  });
});

// A day of receipt may not lie in the future.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2028-06-30T10:00:00') });
});
afterAll(() => {
  vi.useRealTimers();
});

// The defects this net found, and the cases that must stay as they are.
describe('the working days of short-term jobs, case by case', () => {
  const MO_FR = { modell: 'festeTage', wochentage: [0, 1, 2, 3, 4] } as const;
  const tage = (...wochentage: number[]) => ({ modell: 'festeTage', wochentage }) as const;
  const abiturient = {
    person: 'schulende',
    plan: 'studium',
    art: 'aushilfe',
    zeit: MO_FR,
    wochenstunden: 40,
    entgelt: 140_000,
  } as const;
  const studentin = {
    person: 'student',
    art: 'werkstudent',
    von: '2026-07-01',
    bis: '2026-09-30',
    zeit: tage(0, 1),
    wochenstunden: 16,
    entgelt: 100_000,
  } as const;
  const januar = { art: 'kurzfristig', von: '2026-01-02', bis: '2026-01-31', entgelt: 90_000 };
  const februar = { art: 'mehr', von: '2026-02-02', bis: '2026-02-27', entgelt: 90_000 } as const;
  const andere = /vereinbarten Arbeitszeit sind es andere Arbeitstage als angegeben.*„(\d+)“/;

  it.each<[string, Fall, string, RegExp | undefined]>([
    [
      'GfR Beispiel 3b: 70 von 75 Wochentagen',
      { ...abiturient, von: '2026-06-01', bis: '2026-09-13', arbeitstage: 70 },
      '110 · 0000 · ÜB 0',
      /„101“/,
    ],
    [
      'viel zu wenige Tage genannt',
      { ...abiturient, von: '2026-06-01', bis: '2026-11-30', arbeitstage: 60 },
      '110 · 0000 · ÜB 0',
      andere,
    ],
    [
      'zu viele Tage genannt',
      { ...abiturient, von: '2026-06-01', bis: '2026-10-31', zeit: tage(0, 1), arbeitstage: 90 },
      '101 · 1111 · ÜB 1',
      /„110“/,
    ],
    [
      'andere Tage, die nichts ändern',
      { ...abiturient, von: '2026-06-01', bis: '2026-07-31', arbeitstage: 30 },
      '110 · 0000 · ÜB 0',
      undefined,
    ],
    [
      'Werkstudentin nach einer Aushilfe, 26 + 20 Tage',
      { ...studentin, frueher: [{ ...januar, art: 'kurzfristig', tage: 20 }] },
      '110 · 0000 · ÜB 0',
      undefined,
    ],
    [
      'dieselbe an fünf Tagen, 66 + 20 Tage',
      {
        ...studentin,
        zeit: MO_FR,
        wochenstunden: 20,
        frueher: [{ ...januar, art: 'kurzfristig', tage: 20 }],
      },
      '106 · 0100 · ÜB 1',
      undefined,
    ],
    [
      'nach einer Dauerbeschäftigung ohne Arbeitstage, höchstens 26 + 26',
      { ...studentin, frueher: [februar] },
      '110 · 0000 · ÜB 0',
      undefined,
    ],
    [
      'dieselbe an vier Tagen: es kommt auf die fehlenden Tage an',
      { ...studentin, zeit: tage(0, 1, 2, 3), wochenstunden: 20, frueher: [februar] },
      '106 · 0100 · ÜB 1',
      /„110“/,
    ],
    [
      'länger als drei Monate, mit fehlenden früheren Tagen',
      { ...studentin, bis: '2026-11-30', frueher: [februar] },
      '106 · 0100 · ÜB 1',
      /Personengruppe 110, Beitragsgruppen 0000/,
    ],
    [
      'neben einer Aushilfe, die am selben Tag begann, zusammen über 90 Kalendertage',
      {
        ...studentin,
        zeit: tage(0, 1, 2, 3),
        neben: {
          art: 'kurzfristig',
          von: '2026-07-01',
          bis: '2026-08-15',
          entgelt: 40_000,
          wochenstunden: 8,
        },
      },
      '110 · 0000 · ÜB 0',
      /Arbeitstage der laufenden sind nicht bekannt/,
    ],
    [
      'Schülerin mit einer Aushilfe nach einer Dauerbeschäftigung ohne Arbeitstage',
      {
        person: 'schueler',
        art: 'aushilfe',
        von: '2026-07-01',
        bis: '2026-09-30',
        zeit: tage(0, 1),
        wochenstunden: 16,
        arbeitstage: 26,
        entgelt: 100_000,
        frueher: [februar],
      },
      '110 · 0000 · ÜB 0',
      undefined,
    ],
  ])('%s', (_, fall, schluessel, meldung) => {
    const app = vorschlag(fragebogen(fall, form), form.definition);
    expect(alsText(app)).toBe(schluessel);
    if (meldung) expect(app.zweifel.pgr).toMatch(meldung);
    else expect(app.zweifel.pgr).toBeUndefined();
  });

  it('a week of an internship at a berufliche Schule is asked about, not refused', () => {
    const app = vorschlag(
      fragebogen(
        {
          person: 'schueler',
          schulart: 'beruflich',
          art: 'schulpraktikum',
          von: '2026-06-01',
          bis: '2026-06-05',
          zeit: MO_FR,
          wochenstunden: 35,
          entgelt: 0,
        },
        form,
      ),
      form.definition,
    );
    expect(app.gesperrt).toEqual([]);
    expect(app.zweifel.pgr).toContain('190');
  });
});

describe('the answers of the cases', () => {
  it.each(GRUPPEN)('are asked and taken by the app, %s', (gruppe) => {
    for (const fall of faelle(gruppe, 12, SAAT)) {
      const { q, abgelehnt } = beantwortet(fall, form);
      expect(abgelehnt, JSON.stringify(fall)).toEqual([]);
      expect(vorschlag(fragebogen(fall, form), form.definition)).toEqual(
        vorschlag(q, form.definition),
      );
    }
  });
});

describe('every case ends with the right key or with a message that names the doubt', () => {
  it.each(GRUPPEN)(
    '%s',
    (gruppe) => {
      const abweichungen: Abweichung[] = [];
      for (const fall of faelle(gruppe, ANZAHL[gruppe] * (WEIT ? 4 : 1), SAAT)) {
        const q = fragebogen(fall, form);
        const app = vorschlag(q, form.definition);
        const soll = urteil(fall);
        const was = verstoss(fall, app, soll, () => hinweise(q, form.definition));
        if (was === undefined) continue;
        const richtig = soll.richtig.map(alsText).join(' oder ');
        abweichungen.push({
          was: `${was} (${app.pgr} statt ${soll.richtig.map(({ pgr }) => pgr).join('/')})`,
          fall,
          zeile: `App ${alsText(app)}, richtig ${richtig}`,
        });
      }
      expect(bericht(abweichungen)).toEqual([]);
    },
    300_000,
  );
});

// Audit 2026-12-26: the hint to add allowances and benefits in kind came wherever the pay lay within the
// Minijob limit, also in a prescribed internship or a short-term job, where that limit decides nothing.
// Then it was missing where a job is short-term only up to that limit, and at the limit of 325 €.
describe('other pay is named exactly where a pay limit decides the key', () => {
  it.each(GRUPPEN)(
    '%s',
    (gruppe) => {
      const abweichungen: Abweichung[] = [];
      for (const einer of faelle(gruppe, ANZAHL[gruppe] * (WEIT ? 4 : 1), SAAT)) {
        const grenze = geringfuegigkeitsgrenze(einer.von);
        const { einmalzahlung = 0, ...ohne } = einer;
        // Drawn above the limit, a case is judged right at it.
        const fall =
          einer.entgelt * 12 + einmalzahlung > grenze * 12 ? { ...ohne, entgelt: grenze } : einer;
        const q = fragebogen(fall, form, { agWeitereBezuege: 'Zulage nach Vereinbarung' });
        const app = vorschlag(q, form.definition);
        if (app.gesperrt.length > 0) continue;
        const darueber = urteil({ ...fall, entgelt: grenze + 5_000 }).richtig.map(alsText);
        // No defect: another Minijob, which the hint leaves to the others, and earlier jobs of the year or a
        // „prüfen“, with which it does not take the job for surely short-term.
        const zaehlt =
          !darueber.includes(alsText(app)) ||
          fall.neben?.art === 'minijob' ||
          fall.frueher !== undefined ||
          app.zweifel.pgr !== undefined;
        // An Aushilfe that is no short-term job after all is rare and has no such hint (CLAUDE.md). A
        // Werkstudent job or an internship may be short-term only up to the limit, after earlier jobs.
        const nurBisZurGrenze =
          app.pgr === '110' && darueber.every((wert) => !wert.startsWith('110'));
        const noetig = (app.pgr === '109' || nurBisZurGrenze) && fall.art !== 'aushilfe';
        const genannt = hinweise(q, form.definition).some(({ id }) =>
          id.startsWith('weitereBezuegeImMinijob'),
        );
        if (genannt ? zaehlt : !noetig) continue;
        abweichungen.push({
          was: genannt ? 'Hinweis, wo die Grenze nichts entscheidet' : 'kein Hinweis',
          fall,
          zeile: `App ${alsText(app)}, über der Grenze ${darueber.join(' oder ')}`,
        });
      }
      expect(bericht(abweichungen)).toEqual([]);
    },
    300_000,
  );

  it('325 € in a training and a prescribed internship before or after the studies', () => {
    const abweichungen: Abweichung[] = [];
    const gezogen = GRUPPEN.flatMap((gruppe) => faelle(gruppe, ANZAHL[gruppe], SAAT)).filter(
      ({ art }) => art === 'ausbildung' || art === 'vorpraktikum' || art === 'pflichtpraktikum',
    );
    for (const einer of gezogen) {
      for (const entgelt of [0, 1, GERINGVERDIENERGRENZE, GERINGVERDIENERGRENZE + 1]) {
        const fall = { ...einer, entgelt };
        const q = fragebogen(fall, form, { agWeitereBezuege: 'Zulage nach Vereinbarung' });
        const app = vorschlag(q, form.definition);
        if (app.gesperrt.length > 0) continue;
        const mehr = urteil({ ...fall, entgelt: GERINGVERDIENERGRENZE + 5_000 });
        // Whether the KV is 1 or, in a short fixed term, 3 does not hang on the pay; whether it is 0 does.
        const zaehlt = !mehr.richtig.some(
          ({ pgr, bgr }) => pgr === app.pgr && bgr.startsWith('0') === app.bgr.startsWith('0'),
        );
        const genannt = hinweise(q, form.definition).some(
          ({ id }) => id === 'weitereBezuegeInAusbildung',
        );
        if (genannt === zaehlt) continue;
        abweichungen.push({
          was: genannt ? 'Hinweis, wo die Grenze nichts entscheidet' : 'kein Hinweis',
          fall,
          zeile: `App ${alsText(app)}`,
        });
      }
    }
    expect(gezogen.length).toBeGreaterThan(100);
    expect(bericht(abweichungen)).toEqual([]);
  }, 300_000);
});
