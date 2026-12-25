// Safety net for the social-security proposals of the Personalfragebogen draft 1.4.0 around studies, training and
// short-term work: thousands of invented cases against a reference calculator written from the legal texts
// (`svAusbildungRechner.ts`). Every case has to end with the right key or with a message that names the doubt.
//
// NETZ=weit draws a wider grid, in parts: NETZ_TEIL=1, 2, … A deviation is a defect of the app or of the
// calculator; it is settled there, never listed here as accepted.
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { formVersion } from '../support/formFiles';
import { beantwortet, fragebogen, vorschlag, type AppErgebnis } from './svAusbildungApp';
import { faelle, GRUPPEN, type Gruppe } from './svAusbildungFaelle';
import {
  kalendertage,
  letzterTag,
  urteil,
  type Fall,
  type Schluessel,
  type Urteil,
} from './svAusbildungRechner';

const form: RegisteredForm = formVersion('personalfragebogen', '1.4.0');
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

/** What the rule is hurt by; undefined where the case ends right or with its message. */
function verstoss(app: AppErgebnis, soll: Urteil): string | undefined {
  if (soll.unstaendig) {
    return app.gesperrt.some((id) => id.startsWith('unstaendig'))
      ? undefined
      : 'unständig, aber nicht gesperrt';
  }
  if (app.gesperrt.length > 0) return `gesperrt: ${app.gesperrt.join(', ')}`;
  if (app.selten) {
    return soll.gewoehnlich === 'ja' ? 'gewöhnlicher Fall mit Seltenheits-Marke' : undefined;
  }
  if (soll.gewoehnlich === 'nein') return 'seltener Fall ohne Marke';

  const { pgr, ziffern, uebergang } = app.zweifel;
  const geprueft = pgr !== undefined || uebergang !== undefined || ziffern.some(Boolean);
  const gleich = (wert: Schluessel) => alsText(wert) === alsText(app);
  if (soll.richtig.some(gleich)) {
    if (soll.offen !== undefined && !geprueft) return `offen (${soll.offen}), aber kein „prüfen“`;
    return geprueft && soll.offen === undefined && soll.pruefenErlaubt === undefined
      ? 'gering: „prüfen“, obwohl die Angaben den Schlüssel klären'
      : undefined;
  }
  // A wrong key: each part that differs from a right one has to say so itself.
  const benannt = soll.richtig.some(
    (wert) =>
      (wert.pgr === app.pgr ? true : pgr !== undefined) &&
      [...wert.bgr].every(
        (ziffer, i) => ziffer === app.bgr[i] || ziffern[i] !== undefined || wert.pgr !== app.pgr,
      ) &&
      (wert.bgr === app.bgr || ziffern.some(Boolean)) &&
      (wert.uebergang === app.uebergang || uebergang !== undefined || wert.pgr !== app.pgr),
  );
  if (!benannt) return 'falscher Schlüssel ohne Meldung';
  if (soll.mitPruefen?.some(gleich)) {
    return soll.richtig.some((wert) => pgr?.includes(wert.pgr)) ||
      pgr?.includes('nicht kurzfristig')
      ? undefined
      : '„prüfen“, das den richtigen Schlüssel nicht nennt';
  }
  return soll.offen === undefined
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
        const app = vorschlag(fragebogen(fall, form), form.definition);
        const soll = urteil(fall);
        const was = verstoss(app, soll);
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
