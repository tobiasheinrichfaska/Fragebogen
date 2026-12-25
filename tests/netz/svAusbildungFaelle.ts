// The cases of the safety net: drawn at random, but always the same ones, and most of them right at a limit —
// three months, 70 working days, 90 calendar days with earlier jobs, 20 hours, 26 weeks, the pay limits.
import {
  arbeitstage,
  dauer,
  geringfuegigkeitsgrenze,
  kalendertage,
  letzterTag,
  plusTage,
  type Arbeitszeit,
  type Fall,
  type FruehereZeit,
} from './svAusbildungRechner';

/** Reproducible random numbers (mulberry32). */
export function zufall(saat: number) {
  let zustand = saat >>> 0;
  const naechste = () => {
    zustand = (zustand + 0x6d2b79f5) >>> 0;
    let t = zustand;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const ganz = (von: number, bis: number) => von + Math.floor(naechste() * (bis - von + 1));
  return {
    ganz,
    wahr: (anteil: number) => naechste() < anteil,
    aus: <T>(werte: readonly T[]): T => werte[ganz(0, werte.length - 1)] as T,
  };
}
type Zufall = ReturnType<typeof zufall>;

function beginn(z: Zufall): string {
  const jahr = z.aus(['2026', '2027']);
  const monat = String(z.ganz(1, 12)).padStart(2, '0');
  const erster = `${jahr}-${monat}-01`;
  return z.wahr(0.4) ? erster : plusTage(erster, z.aus([14, 15, 27, z.ganz(0, 27)]));
}

function arbeitszeit(z: Zufall): Arbeitszeit {
  const tageProWoche = z.aus([1, 2, 2, 3, 3, 4, 5, 5, 5, 6]);
  const alle = [0, 1, 2, 3, 4, 5, 6];
  while (alle.length > tageProWoche) alle.splice(z.ganz(0, alle.length - 1), 1);
  if (z.wahr(0.55)) return { modell: 'festeTage', wochentage: alle };
  return z.aus<Arbeitszeit>([
    { modell: 'wechselnd', tageProWoche },
    { modell: 'gleitzeit', tageProWoche },
    { modell: 'vertrauen', tageProWoche },
    { modell: 'monatsstunden', tageProWoche },
    { modell: 'schicht', wochen: 2, tage: tageProWoche * 2 - z.ganz(0, 1) },
    { modell: 'schicht', wochen: 3, tage: tageProWoche * 3 + z.ganz(0, 2) },
    { modell: 'jahresarbeitszeit', tageImJahr: tageProWoche * 45 + z.ganz(0, 6) },
    { modell: 'abruf' },
  ]);
}

/** The middle of the possible working days. */
const etwa = (zeit: Arbeitszeit, von: string, bis: string) => {
  const { min, max } = arbeitstage(zeit, von, bis);
  return Math.round((min + max) / 2);
};

/** The first day on which the job reaches so many working days, at most a year away. */
function bisZuTagen(zeit: Arbeitszeit, von: string, tage: number): string {
  let bis = von;
  while (etwa(zeit, von, bis) < tage && dauer(von, bis) < 360) bis = plusTage(bis, 1);
  return bis;
}

function ende(z: Zufall, von: string, zeit: Arbeitszeit): string {
  const dreiMonate = letzterTag(von, 3);
  return z.aus([
    () => plusTage(dreiMonate, z.aus([-1, 0, 1])),
    () => plusTage(von, z.ganz(2, 80)),
    () => letzterTag(von, z.aus([1, 2])),
    () => bisZuTagen(zeit, von, z.aus([69, 70, 71])),
    () => bisZuTagen(zeit, von, z.ganz(20, 120)),
    () => letzterTag(von, z.ganz(4, 11)),
  ])();
}

function entgelt(z: Zufall, von: string): number {
  const grenze = geringfuegigkeitsgrenze(von);
  return z.aus([
    grenze,
    grenze + 1,
    z.ganz(200, 600) * 100,
    z.ganz(650, 1900) * 100,
    z.ganz(650, 1900) * 100,
    z.ganz(650, 1900) * 100,
    200_000,
    200_001,
    z.ganz(2001, 3000) * 100,
  ]);
}

/** Earlier times of the year, one after the other, all over before the job begins. */
function fruehereZeiten(z: Zufall, von: string, eigene: { bis?: string; tage: number }) {
  const jahr = von.slice(0, 4);
  const jahresanfang = `${jahr}-01-01`;
  const zeiten: FruehereZeit[] = [];
  let frei = z.wahr(0.1) ? `${String(Number(jahr) - 1)}-12-08` : jahresanfang;
  const anzahl = z.aus([1, 1, 2]);
  for (let i = 0; i < anzahl; i += 1) {
    const ab = plusTage(frei, z.ganz(0, 12));
    const bis = plusTage(ab, z.aus([z.ganz(4, 40), z.ganz(20, 89)]));
    if (bis >= von) break;
    const art = z.aus([
      ...(['kurzfristig', 'kurzfristig', 'kurzfristig', 'kurzfristig', 'kurzfristig'] as const),
      ...(['minijob', 'mehr', 'mehr', 'ausland', 'arbeitsuchend'] as const),
    ]);
    // The working days are voluntary, and a continuous job is entered without them.
    const ohneTage = z.wahr(
      { kurzfristig: 0.1, minijob: 0.5, mehr: 0.4, ausland: 1, arbeitsuchend: 1 }[art],
    );
    zeiten.push({
      art,
      von: ab,
      bis,
      ...(ohneTage
        ? {}
        : { tage: Math.max(1, Math.min(70, Math.round((dauer(ab, bis) * z.ganz(1, 6)) / 7))) }),
      entgelt: z.aus([50_000, 90_000, 150_000]),
    });
    frei = plusTage(bis, 1);
  }
  const letzte = zeiten.at(-1);
  if (letzte?.art !== 'kurzfristig' || letzte.von < jahresanfang || letzte.tage === undefined) {
    return zeiten;
  }
  // Half of them right at the working-day limit or at the 90 calendar days, together with this job.
  const andere = zeiten.slice(0, -1).filter(({ art }) => art === 'kurzfristig');
  if (z.wahr(0.4)) {
    const schon = andere.reduce((summe, { tage = 0 }) => summe + tage, eigene.tage);
    const tage = z.aus([69, 70, 71]) - schon;
    if (tage >= 1 && tage <= dauer(letzte.von, letzte.bis)) letzte.tage = tage;
  } else if (z.wahr(0.5) && eigene.bis !== undefined) {
    const imJahr = eigene.bis > `${jahr}-12-31` ? `${jahr}-12-31` : eigene.bis;
    const schon = andere.reduce(
      (summe, zeit) => summe + kalendertage(zeit.von, zeit.bis),
      kalendertage(von, imJahr),
    );
    const ziel = z.aus([89, 90, 91]) - schon;
    let bis = letzte.von;
    while (kalendertage(letzte.von, bis) < ziel) bis = plusTage(bis, 1);
    if (ziel >= 1 && bis < von) {
      letzte.bis = bis;
      letzte.tage = Math.min(letzte.tage ?? 1, dauer(letzte.von, bis));
    }
  }
  return zeiten;
}

const stundenJeWoche = (z: Zufall, zeit: Arbeitszeit) => {
  const tage =
    zeit.modell === 'festeTage'
      ? zeit.wochentage.length
      : 'tageProWoche' in zeit
        ? zeit.tageProWoche
        : 3;
  return tage * z.aus([4, 6, 8]);
};

function mitFrueheren(z: Zufall, fall: Fall): Fall {
  // Who names another kind of job than the employer may not be asked about the year.
  if (z.wahr(0.4) || fall.artLautPerson !== undefined) return fall;
  const tage = fall.arbeitstage ?? (fall.bis ? etwa(fall.zeit, fall.von, fall.bis) : 100);
  const frueher = fruehereZeiten(z, fall.von, { ...(fall.bis ? { bis: fall.bis } : {}), tage });
  return frueher.length === 0 ? fall : { ...fall, frueher };
}

/** Mostly what the working time gives; some employers leave out holidays and paid leave, some count too many. */
const genannteArbeitstage = (z: Zufall, kalender: number, tage: number) =>
  Math.min(
    kalender,
    Math.max(1, Math.round(tage * z.aus([1, 1, 1, 1, 1, 1, 1, 0.95, 0.85, 0.75, 1.15, 1.4]))),
  );

/** Another job beside this one, as students have it: insured, or a second Aushilfe for some weeks. */
const zweiterJob = (z: Zufall, von: string): Pick<Fall, 'neben'> =>
  z.wahr(0.5)
    ? {
        neben: {
          art: 'svpflichtig',
          entgelt: z.aus([90_000, 120_000]),
          wochenstunden: z.aus([10, 12]),
        },
      }
    : {
        neben: {
          art: 'kurzfristig',
          entgelt: z.aus([40_000, 90_000]),
          wochenstunden: z.aus([8, 12]),
          von: plusTage(von, -z.ganz(0, 20)),
          bis: plusTage(von, z.ganz(10, 50)),
        },
      };

/** The person names another kind of job than the employer. */
const andereArt = (
  z: Zufall,
  arten: readonly NonNullable<Fall['artLautPerson']>[],
): Pick<Fall, 'artLautPerson'> => (z.wahr(0.06) ? { artLautPerson: z.aus(arten) } : {});

const PLAENE = [
  'studium',
  'schule',
  'ausbildung',
  'freiwilligendienst',
  'arbeit',
  'offen',
] as const;

const einmal = (z: Zufall) =>
  z.wahr(0.12) ? { einmalzahlung: z.aus([10_000, 30_000, 60_000]) } : {};

/** Nobody works more than ten hours a day (§ 3 ArbZG); the app refuses more than 24. */
function hoechstensZehnStunden(fall: Fall): Fall {
  const tage = arbeitstage(fall.zeit, fall.von, plusTage(fall.von, 41)).max / 6;
  return { ...fall, wochenstunden: Math.min(fall.wochenstunden, Math.floor(tage * 10)) };
}

export type Gruppe = keyof typeof ZIEHEN;

const ZIEHEN = {
  /** Short-term helpers: students and pupils, or next to a main job; some others, who are rare. */
  aushilfe(z: Zufall): Fall {
    const von = beginn(z);
    const zeit = arbeitszeit(z);
    const bis = ende(z, von, zeit);
    const person = z.aus([
      'student',
      'student',
      'schueler',
      'schueler',
      'arbeitnehmer',
      'schulende',
      'schulende',
      'studienbewerber',
      'haushalt',
    ] as const);
    return mitFrueheren(z, {
      person,
      ...(person === 'schueler'
        ? { schulart: z.aus(['allgemein', 'allgemein', 'beruflich']) }
        : {}),
      ...(person === 'schulende' || person === 'studienbewerber' ? { plan: z.aus(PLAENE) } : {}),
      ...(person === 'arbeitnehmer'
        ? { neben: { art: 'svpflichtig', entgelt: 250_000, wochenstunden: 38 } }
        : person === 'student' && z.wahr(0.1)
          ? zweiterJob(z, von)
          : {}),
      ...andereArt(
        z,
        person === 'student' ? ['werkstudent', 'minijob'] : ['minijob', 'festeStelle'],
      ),
      art: 'aushilfe',
      von,
      bis,
      zeit,
      wochenstunden: stundenJeWoche(z, zeit),
      arbeitstage: genannteArbeitstage(z, dauer(von, bis), etwa(zeit, von, bis)),
      entgelt: entgelt(z, von),
      ...einmal(z),
      ...(z.wahr(0.1) ? { landwirtschaft: true } : {}),
      ...(z.wahr(0.1) ? { privat: true } : {}),
    });
  },
  /** Werkstudenten in the term. */
  werkstudent(z: Zufall): Fall {
    const von = beginn(z);
    const zeit = arbeitszeit(z);
    const wochenstunden = z.wahr(0.4) ? z.aus([19, 20, 20.5, 21, 25]) : stundenJeWoche(z, zeit);
    // More hours in the breaks than in the lecture period, or the other way round.
    const inDerVorlesungszeit = z.wahr(0.15) ? z.aus([12, 18, 24]) : wochenstunden;
    const { bis, ...rest } = {
      bis: z.wahr(0.35) ? undefined : ende(z, von, zeit),
      ...einmal(z),
      ...(inDerVorlesungszeit === wochenstunden
        ? {}
        : { vorlesungszeitStunden: inDerVorlesungszeit }),
      ...(inDerVorlesungszeit > 20 ? { randzeiten: z.wahr(0.6) } : {}),
      ...(z.wahr(0.1) ? { privat: true } : {}),
      ...(z.wahr(0.2)
        ? { rvBefreit: z.aus(['rechtzeitig', 'rechtzeitig', 'spaeter'] as const) }
        : {}),
      ...(z.wahr(0.1)
        ? { neben: { art: 'minijob', entgelt: 30_000, wochenstunden: z.aus([5, 7]) } as const }
        : z.wahr(0.12)
          ? zweiterJob(z, von)
          : {}),
      ...andereArt(z, ['aushilfe', 'festeStelle', 'minijob']),
    };
    return mitFrueheren(z, {
      person: 'student',
      art: 'werkstudent',
      von,
      ...(bis === undefined ? {} : { bis }),
      zeit,
      wochenstunden,
      entgelt: entgelt(z, von),
      ...rest,
    });
  },
  /** Students who work only in the semester breaks, often after other jobs of the year. */
  semesterferien(z: Zufall): Fall {
    const jahr = z.aus(['2026', '2027']);
    const von = plusTage(z.aus([`${jahr}-02-01`, `${jahr}-07-15`]), z.ganz(0, 20));
    const zeit = arbeitszeit(z);
    const laenge = z.aus([z.ganz(6, 60), z.ganz(40, 75), 0]);
    const bis = laenge > 0 ? plusTage(von, laenge) : plusTage(letzterTag(von, 3), z.ganz(-1, 8));
    const vorher = (tage: number) => ({ von: plusTage(von, -tage - 5), bis: plusTage(von, -6) });
    return mitFrueheren(z, {
      person: 'student',
      art: 'werkstudent',
      nurSemesterferien: true,
      von,
      ...(z.wahr(0.1) ? {} : { bis }),
      zeit,
      wochenstunden: z.aus([20, 30, 40, 40]),
      entgelt: entgelt(z, von),
      ...(z.wahr(0.15)
        ? { ueber20: [vorher(z.aus([181, 182, 183]) - dauer(von, bis))] }
        : z.wahr(0.1)
          ? { ueber20: [vorher(z.ganz(30, 200))] }
          : {}),
    });
  },
  /** Internships nobody prescribes. */
  praktikum(z: Zufall): Fall {
    const von = beginn(z);
    const zeit = arbeitszeit(z);
    const wochenstunden = z.wahr(0.3) ? z.aus([20, 20.5]) : stundenJeWoche(z, zeit);
    return mitFrueheren(z, {
      person: z.aus(['student', 'student', 'student', 'schulende']),
      art: 'praktikum',
      von,
      bis: ende(z, von, zeit),
      zeit,
      wochenstunden,
      ...(wochenstunden > 20 ? { randzeiten: false } : {}),
      entgelt: entgelt(z, von),
      ...(z.wahr(0.2)
        ? { rvBefreit: z.aus(['rechtzeitig', 'rechtzeitig', 'spaeter'] as const) }
        : {}),
    });
  },
  /** Internships the studies prescribe: during them, or before and after. */
  pflichtpraktikum(z: Zufall): Fall {
    const von = beginn(z);
    const zeit = arbeitszeit(z);
    const waehrend = z.wahr(0.7);
    return {
      person: waehrend ? 'student' : 'schulende',
      art: waehrend ? 'pflichtpraktikum' : 'vorpraktikum',
      von,
      bis: ende(z, von, zeit),
      zeit,
      wochenstunden: z.aus([15, 20, 30, 40]),
      entgelt: z.aus([0, 32_500, 32_501, entgelt(z, von)]),
      ...einmal(z),
      ...(z.wahr(0.15) ? { privat: true } : {}),
    };
  },
  /** School internships: a few days or weeks without pay. */
  schulpraktikum(z: Zufall): Fall {
    const von = beginn(z);
    const montag = plusTage(von, (11 - ((dauer('1970-01-01', von) - 1) % 7)) % 7);
    return {
      person: 'schueler',
      schulart: z.aus(['allgemein', 'allgemein', 'beruflich']),
      art: 'schulpraktikum',
      von: montag,
      bis: plusTage(montag, z.aus([4, 4, 11, 18])),
      zeit: { modell: 'festeTage', wochentage: [0, 1, 2, 3, 4] },
      wochenstunden: z.aus([30, 35, 40]),
      entgelt: 0,
    };
  },
  /** Trainees: the pay limits, never a Minijob or the Übergangsbereich. */
  ausbildung(z: Zufall): Fall {
    const von = beginn(z);
    return {
      person: z.aus(['schulende', 'schulende', 'schueler', 'arbeitnehmer', 'haushalt']),
      plan: 'ausbildung',
      art: 'ausbildung',
      von,
      bis: letzterTag(von, z.aus([24, 36, 42])),
      zeit: { modell: 'festeTage', wochentage: [0, 1, 2, 3, 4] },
      wochenstunden: z.aus([20, 30, 40]),
      entgelt: z.aus([32_500, 32_501, 30_000, 60_300, 72_400, 95_000, 120_000, 200_000, 200_001]),
      ...einmal(z),
    };
  },
  /** Pupils, students and school-leavers in a Minijob or a job called insured, some for weeks only. */
  minijobUndFesteStelle(z: Zufall): Fall {
    const von = beginn(z);
    const zeit = arbeitszeit(z);
    const person = z.aus(['schueler', 'student', 'schulende', 'schulende'] as const);
    const art = z.aus(['minijob', 'festeStelle'] as const);
    const lang = ende(z, von, zeit);
    const grenze = geringfuegigkeitsgrenze(von);
    return {
      person,
      ...(person === 'schulende' ? { plan: z.aus(PLAENE) } : {}),
      art,
      von,
      ...(z.wahr(0.5) ? { bis: lang } : {}),
      ...andereArt(z, ['aushilfe', 'werkstudent']),
      zeit,
      wochenstunden: stundenJeWoche(z, zeit),
      entgelt:
        art === 'minijob' ? z.aus([grenze, grenze - 10_000, 30_000]) : entgelt(z, von) + 50_000,
      ...einmal(z),
      ...(art === 'minijob' && z.wahr(0.3)
        ? { rvBefreit: z.aus(['rechtzeitig', 'rechtzeitig', 'spaeter'] as const) }
        : {}),
      ...(art === 'minijob' && z.wahr(0.15) ? { privat: true } : {}),
    };
  },
};

export const GRUPPEN = Object.keys(ZIEHEN) as Gruppe[];

export function faelle(gruppe: Gruppe, anzahl: number, saat: number): Fall[] {
  const z = zufall(saat * 1000 + GRUPPEN.indexOf(gruppe));
  return Array.from({ length: anzahl }, () => {
    const fall = hoechstensZehnStunden(ZIEHEN[gruppe](z));
    const mitStundenlohn = z.wahr(0.4) && gruppe !== 'ausbildung' && fall.entgelt > 0;
    return mitStundenlohn ? { ...fall, stundenlohn: true } : fall;
  });
}
