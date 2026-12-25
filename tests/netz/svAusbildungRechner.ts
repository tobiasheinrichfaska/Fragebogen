// Reference calculator for the social-security keys of students, pupils, interns, trainees and short-term
// helpers — written from the legal texts, not from the rule tables of the form, which it is there to test.
//
// Sources: §§ 7, 8, 20 SGB IV; §§ 5, 6, 44 SGB V; §§ 5, 6, 172 SGB VI; § 27 SGB III; Geringfügigkeits-
// Richtlinien 2026 („GfR“, with their example numbers); Gemeinsames Rundschreiben Studenten und Praktikanten
// of 23.11.2016 („RS“); DEÜV Anlage 2 of 17.06.2026; Rundschreiben Übergangsbereich of 20.12.2022.
//
// It knows three answers (`Urteil`): the key; one of several keys, then the app must say „prüfen“; and
// outside the common cases, where the app must carry „Seltene Fallkonstellation – prüfen“.

export type Tag = string; // YYYY-MM-DD

/** How the working time is agreed: from it follow the working days of the job. */
export type Arbeitszeit =
  | { modell: 'festeTage'; wochentage: readonly number[] } // 0 = Monday … 6 = Sunday
  | { modell: 'wechselnd' | 'gleitzeit' | 'vertrauen' | 'monatsstunden'; tageProWoche: number }
  | { modell: 'schicht'; wochen: number; tage: number }
  | { modell: 'jahresarbeitszeit'; tageImJahr: number }
  | { modell: 'abruf' };

export interface FruehereZeit {
  art: 'kurzfristig' | 'minijob' | 'mehr' | 'ausland' | 'arbeitsuchend';
  von: Tag;
  bis: Tag;
  /** Working days as the person states them; missing for a continuous job. */
  tage?: number;
  /** Cents a month. */
  entgelt: number;
}

export interface Fall {
  person: 'student' | 'schueler' | 'schulende' | 'arbeitnehmer' | 'haushalt';
  schulart?: 'allgemein' | 'beruflich';
  plan?: 'studium' | 'schule' | 'ausbildung' | 'freiwilligendienst';
  privat?: boolean;
  art:
    | 'aushilfe'
    | 'werkstudent'
    | 'praktikum' // nobody prescribes it
    | 'pflichtpraktikum' // prescribed, during the studies
    | 'vorpraktikum' // prescribed, before or after them
    | 'schulpraktikum' // a few weeks a school organises
    | 'ausbildung'
    | 'festeStelle'
    | 'minijob';
  von: Tag;
  bis?: Tag;
  zeit: Arbeitszeit;
  wochenstunden: number;
  nurSemesterferien?: boolean;
  /** The hours above 20 lie at weekends, in the evening or at night. */
  randzeiten?: boolean;
  /** Working days of an Aushilfe, as the employer states them. */
  arbeitstage?: number;
  /** Cents a month. */
  entgelt: number;
  /** A one-off payment a year with entitlement, cents. */
  einmalzahlung?: number;
  frueher?: readonly FruehereZeit[];
  /** Periods of the last twelve months with more than 20 hours a week. */
  ueber20?: readonly { von: Tag; bis: Tag }[];
  /** One other job that runs all the time. */
  neben?: { art: 'svpflichtig' | 'minijob'; entgelt: number; wochenstunden: number };
  /** The request for the exemption from the RV arrived in the month of the start, or only in the next one. */
  rvBefreit?: 'rechtzeitig' | 'spaeter';
  landwirtschaft?: boolean;
}

export interface Schluessel {
  pgr: string;
  /** KV, RV, AV, PV. */
  bgr: string;
  uebergang: '0' | '1';
}

export interface Urteil {
  /** The right keys; more than one only where `offen` says why, or where the employer may choose. */
  richtig: readonly Schluessel[];
  /** The answers do not settle it: the app must say „prüfen“. */
  offen?: string;
  /** Settled, but a „prüfen“ is no defect: the sources or CLAUDE.md name a doubt. */
  pruefenErlaubt?: string;
  /**
   * Keys the app may give instead with a „prüfen“ that names the right one: a job that is short-term, or not,
   * by its working days alone, which the app estimates and never lets decide where the job lasts over three
   * months or the working time is an average (CLAUDE.md, Known Limitations, GfR B 2.3.1).
   */
  mitPruefen?: readonly Schluessel[];
  /** One of the common cases the owner named; everything else carries the mark. */
  gewoehnlich: Dreiwertig;
  /** Under a week and insured: unständig (DEÜV Anlage 2, 117 and 118), refused by the form. */
  unstaendig: boolean;
}

/** Yes, no, or not to be told from the answers. */
export type Dreiwertig = 'ja' | 'nein' | 'offen';

// ---- Days -------------------------------------------------------------------------------------------

const TAG_MS = 86_400_000;
const nummer = (tag: Tag) => Date.parse(`${tag}T00:00:00Z`) / TAG_MS;
const tagVon = (n: number): Tag => new Date(n * TAG_MS).toISOString().slice(0, 10);
export const plusTage = (tag: Tag, tage: number): Tag => tagVon(nummer(tag) + tage);
/** Both days included. */
export const dauer = (von: Tag, bis: Tag) => nummer(bis) - nummer(von) + 1;

/** The last day of a period of whole months that begins with `von` (§§ 187 Abs. 2, 188 Abs. 2, 3 BGB). */
export function letzterTag(von: Tag, monate: number): Tag {
  const [jahr, monat, tag] = von.split('-').map(Number) as [number, number, number];
  const ersterDesMonats = Date.UTC(jahr, monat - 1 + monate, 1) / TAG_MS;
  const naechster = Date.UTC(jahr, monat + monate, 1) / TAG_MS;
  // The corresponding day less one; is it missing in that month, the month's last day.
  return tagVon(Math.min(ersterDesMonats + tag - 2, naechster - 1));
}

/**
 * Calendar days when periods are added up (GfR B 2.3.2): a full calendar month 30, else a full month from
 * day to day 30, the rest as they are. Examples 40 (50 days), 43a (68), 44 (57 and 59), 48 (105 and 38).
 */
export function kalendertage(von: Tag, bis: Tag): number {
  let volle = 0;
  let tageVoller = 0;
  for (let erster = `${von.slice(0, 7)}-01`; erster <= bis;) {
    const letzter = letzterTag(erster, 1);
    if (erster >= von && letzter <= bis) {
      volle += 1;
      tageVoller += dauer(erster, letzter);
    }
    erster = plusTage(letzter, 1);
  }
  if (volle > 0) return volle * 30 + dauer(von, bis) - tageVoller;
  let summe = 0;
  let beginn = von;
  while (letzterTag(beginn, 1) <= bis) {
    summe += 30;
    beginn = plusTage(letzterTag(beginn, 1), 1);
  }
  return summe + dauer(beginn, bis);
}

/** The least and the most a number can be. */
interface Spanne {
  min: number;
  max: number;
}
const genau = (n: number): Spanne => ({ min: n, max: n });
const plus = (a: Spanne, b: Spanne): Spanne => ({ min: a.min + b.min, max: a.max + b.max });

/** So many working days in so many calendar days, when each `laenge` days hold `tage` of them. */
function verteilt(kalender: number, laenge: number, tage: number): Spanne {
  const ganze = Math.floor(kalender / laenge);
  const rest = kalender % laenge;
  return {
    min: Math.floor(ganze * tage + Math.max(0, tage - (laenge - rest))),
    max: Math.ceil(ganze * tage + Math.min(rest, tage)),
  };
}

/**
 * The working days of a period. Every day with pay counts, holidays and paid leave too (GfR B 2.3), so
 * days of the week that are fixed can simply be counted.
 */
export function arbeitstage(zeit: Arbeitszeit, von: Tag, bis: Tag): Spanne {
  const kalender = dauer(von, bis);
  switch (zeit.modell) {
    case 'festeTage': {
      let anzahl = 0;
      // 1970-01-01 was a Thursday, day 3 of a week that begins on Monday.
      for (let n = nummer(von); n <= nummer(bis); n += 1) {
        if (zeit.wochentage.includes((n + 3) % 7)) anzahl += 1;
      }
      return genau(anzahl);
    }
    case 'schicht':
      return verteilt(kalender, zeit.wochen * 7, zeit.tage);
    case 'jahresarbeitszeit': {
      // Nothing says how the days lie in the year; a tenth more or less stays open.
      const mittel = (zeit.tageImJahr * kalender) / 365;
      return { min: Math.floor(mittel * 0.9), max: Math.ceil(mittel * 1.1) };
    }
    case 'abruf':
      return { min: 1, max: kalender };
    default:
      return verteilt(kalender, 7, zeit.tageProWoche);
  }
}

/** The part of a period in the calendar year of `beginn`; `undefined` where there is none. */
function imJahr(von: Tag, bis: Tag, beginn: Tag): { von: Tag; bis: Tag } | undefined {
  const jahr = beginn.slice(0, 4);
  const ab = von < `${jahr}-01-01` ? `${jahr}-01-01` : von;
  const ende = bis > `${jahr}-12-31` ? `${jahr}-12-31` : bis;
  return ab <= ende ? { von: ab, bis: ende } : undefined;
}

/** A stated number of working days of a period, for the part of it in the year. */
function anteil(tage: number, von: Tag, bis: Tag, teil: { von: Tag; bis: Tag }): Spanne {
  if (teil.von === von && teil.bis === bis) return genau(tage);
  const innen = dauer(teil.von, teil.bis);
  const aussen = dauer(von, bis) - innen;
  return { min: Math.max(0, tage - aussen), max: Math.min(tage, innen) };
}

// ---- Pay --------------------------------------------------------------------------------------------

/** § 8 Abs. 1a SGB IV: 603 € in 2026, 633 € in 2027. */
export const geringfuegigkeitsgrenze = (beginn: Tag) => (beginn < '2027' ? 60_300 : 63_300);
/** § 20 Abs. 2 SGB IV. */
export const OBERGRENZE_UEBERGANG = 200_000;
/** § 20 Abs. 3 Satz 1 Nr. 1 SGB IV. */
export const GERINGVERDIENERGRENZE = 32_500;

/** The calendar months a period touches; the limits are values of the month, also of one begun (GfR B 2.3.3). */
const kalendermonate = (von: Tag, bis: Tag) => {
  const monat = (tag: Tag) => Number(tag.slice(0, 4)) * 12 + Number(tag.slice(5, 7));
  return monat(bis) - monat(von) + 1;
};

/**
 * The regular monthly pay: a one-off payment with entitlement is spread over the time the job is looked at, at
 * most a year (GfR B 2.2.1, example 7c). For a shorter job the app reckons with twelve months and names the
 * other value (CLAUDE.md, Known Limitations): where that decides, the case is open.
 */
function regelmaessigesEntgelt({ entgelt, einmalzahlung = 0, von, bis }: Fall): Spanne {
  const monate = bis === undefined ? 12 : Math.min(12, kalendermonate(von, bis));
  return { min: entgelt + einmalzahlung / 12, max: entgelt + einmalzahlung / monate };
}
const hoechstens = ({ min, max }: Spanne, grenze: number): Dreiwertig =>
  max <= grenze ? 'ja' : min > grenze ? 'nein' : 'offen';

// ---- Short-term jobs --------------------------------------------------------------------------------

/** The limits of § 8 Abs. 1 Nr. 2 SGB IV; in agriculture 15 weeks or 90 days (GfR B 2.3.4). */
const zeitgrenzen = (landwirtschaft = false) =>
  landwirtschaft ? { arbeitstage: 90, kalendertage: 105 } : { arbeitstage: 70, kalendertage: 90 };

const oder = (a: Dreiwertig, b: Dreiwertig): Dreiwertig =>
  a === 'ja' || b === 'ja' ? 'ja' : a === 'nein' && b === 'nein' ? 'nein' : 'offen';
const nicht = { ja: 'nein', nein: 'ja', offen: 'offen' } as const;
const und = (a: Dreiwertig, b: Dreiwertig): Dreiwertig =>
  a === 'nein' || b === 'nein' ? 'nein' : a === 'ja' && b === 'ja' ? 'ja' : 'offen';

/** The stated days of an Aushilfe do not fit the agreed working time. */
function widerspruch({ arbeitstage: genannt, zeit, von, bis }: Fall): boolean {
  if (genannt === undefined || bis === undefined) return false;
  const vereinbart = arbeitstage(zeit, von, bis);
  return genannt < vereinbart.min || genannt > vereinbart.max;
}

/**
 * The days the employer states for an Aushilfe, unless the agreed working time gives more or fewer: then the
 * two answers contradict each other — often holidays and paid leave were left out, which count (GfR B 2.3) —
 * and either may be right.
 */
function eigeneArbeitstage(fall: Fall, bis: Tag): Spanne {
  const vereinbart = arbeitstage(fall.zeit, fall.von, bis);
  const genannt = fall.arbeitstage;
  if (genannt === undefined) return vereinbart;
  if (widerspruch(fall)) {
    return { min: Math.min(genannt, vereinbart.min), max: Math.max(genannt, vereinbart.max) };
  }
  return genau(genannt);
}
/** The same for the part of the job in the year it begins in. */
function eigeneArbeitstageImJahr(fall: Fall, bis: Tag, teil: { von: Tag; bis: Tag }): Spanne {
  const { von, zeit } = fall;
  if (teil.bis === bis) return eigeneArbeitstage(fall, bis);
  const vereinbart = arbeitstage(zeit, teil.von, teil.bis);
  if (fall.arbeitstage === undefined) return vereinbart;
  const genannt = anteil(fall.arbeitstage, von, bis, teil);
  if (!widerspruch(fall)) return genannt;
  return { min: Math.min(genannt.min, vereinbart.min), max: Math.max(genannt.max, vereinbart.max) };
}

/**
 * Within the time limits: the job on its own (three months or 70 days, also across the turn of the year) and
 * together with the earlier short-term jobs of the year it begins in (then 90 calendar days or 70 days; GfR
 * B 2.3.1, 2.3.2). Both limits count alike, one that is kept is enough (BSG B 12 KR 34/19 R).
 */
export function zeitgrenzeEingehalten(fall: Fall): Dreiwertig {
  const { von, bis, landwirtschaft } = fall;
  if (bis === undefined || bis > letzterTag(von, 12)) return 'nein';
  const grenze = zeitgrenzen(landwirtschaft);
  const eigene = eigeneArbeitstage(fall, bis);
  const ende = landwirtschaft ? plusTage(von, 104) : letzterTag(von, 3);
  const allein = oder(bis <= ende ? 'ja' : 'nein', hoechstens(eigene, grenze.arbeitstage));

  const teil = imJahr(von, bis, von);
  const fruehere = (fall.frueher ?? [])
    .filter(({ art }) => art === 'kurzfristig')
    .map((zeit) => ({ ...zeit, teil: imJahr(zeit.von, zeit.bis, von) }))
    .flatMap(({ teil: imStartjahr, ...zeit }) => (imStartjahr ? [{ ...zeit, imStartjahr }] : []));
  if (teil === undefined || fruehere.length === 0) return allein;
  const kalender = fruehere.reduce(
    (summe, { imStartjahr }) => summe + kalendertage(imStartjahr.von, imStartjahr.bis),
    kalendertage(teil.von, teil.bis),
  );
  const tage = fruehere.reduce(
    (summe, { tage: genannt, imStartjahr, ...zeit }) =>
      plus(
        summe,
        genannt === undefined
          ? { min: 1, max: dauer(imStartjahr.von, imStartjahr.bis) }
          : anteil(genannt, zeit.von, zeit.bis, imStartjahr),
      ),
    eigeneArbeitstageImJahr(fall, bis, teil),
  );
  return und(
    allein,
    oder(kalender <= grenze.kalendertage ? 'ja' : 'nein', hoechstens(tage, grenze.arbeitstage)),
  );
}

/**
 * Berufsmäßig (GfR B 2.3.3), only looked at above the Minijob limit: between school and a training or a
 * voluntary service (B 2.3.3.2), or by the jobs of the year (B 2.3.3.3: all but Minijobs and short-term jobs
 * up to the limit, more than both three months and 70 days). Next to a main job not (B 2.3.3.1).
 */
export function berufsmaessig(fall: Fall): Dreiwertig {
  const { von, bis, landwirtschaft, person, plan, neben } = fall;
  if (neben?.art === 'svpflichtig') return 'nein';
  const grenze = geringfuegigkeitsgrenze(von);
  const darunter = hoechstens(regelmaessigesEntgelt(fall), grenze);
  if (darunter === 'ja' || bis === undefined) return 'nein';
  const ueber: Dreiwertig = darunter === 'nein' ? 'ja' : 'offen';
  if (person === 'schulende' && (plan === 'ausbildung' || plan === 'freiwilligendienst'))
    return ueber;

  const teil = imJahr(von, bis, von);
  const zeiten = (fall.frueher ?? []).flatMap((zeit) => {
    const zaehlt =
      zeit.art === 'mehr' ||
      zeit.art === 'ausland' ||
      zeit.art === 'arbeitsuchend' ||
      (zeit.art === 'kurzfristig' && zeit.entgelt > geringfuegigkeitsgrenze(zeit.von));
    const imStartjahr = imJahr(zeit.von, zeit.bis, von);
    return zaehlt && imStartjahr ? [{ ...zeit, imStartjahr }] : [];
  });
  let nachZeiten: Dreiwertig = 'nein';
  if (teil !== undefined && zeiten.length > 0) {
    const grenzen = zeitgrenzen(landwirtschaft);
    const kalender = zeiten.reduce(
      (summe, zeit) => summe + kalendertage(zeit.imStartjahr.von, zeit.imStartjahr.bis),
      kalendertage(teil.von, teil.bis),
    );
    // A continuous job is entered without its working days: at least one a week, at most six.
    const tage = zeiten.reduce(
      (summe, { tage: genannt, imStartjahr, ...zeit }) =>
        plus(
          summe,
          genannt === undefined
            ? {
                min: Math.floor(dauer(imStartjahr.von, imStartjahr.bis) / 7),
                max: Math.ceil((dauer(imStartjahr.von, imStartjahr.bis) * 6) / 7),
              }
            : anteil(genannt, zeit.von, zeit.bis, imStartjahr),
        ),
      eigeneArbeitstageImJahr(fall, bis, teil),
    );
    if (kalender > grenzen.kalendertage) {
      const inTagen = hoechstens(tage, grenzen.arbeitstage);
      nachZeiten = inTagen === 'ja' ? 'nein' : inTagen === 'nein' ? 'ja' : 'offen';
    }
    // Only the time since the person left working life counts (B 2.3.3.3): not known here for the household;
    // the students of the cases are in their fifth semester, so all their jobs of the year count.
    if (nachZeiten === 'ja' && person === 'haushalt') nachZeiten = 'offen';
  }
  return und(nachZeiten, ueber);
}

// ---- Students ---------------------------------------------------------------------------------------

/**
 * The privilege of Werkstudenten (§ 6 Abs. 1 Nr. 3 SGB V, § 27 Abs. 4 Satz 1 Nr. 2 SGB III; RS A 1.2.4): at
 * most 20 hours a week with the other jobs; more only in the semester breaks, or at weekends, in the evening
 * and at night for a fixed term — and at most 26 weeks (182 calendar days) with more than 20 hours in the
 * year that ends with this job.
 */
export function werkstudentenprivileg(fall: Fall): Dreiwertig {
  const { von, bis, wochenstunden, nurSemesterferien = false, randzeiten = false } = fall;
  const stunden = wochenstunden + (fall.neben?.wochenstunden ?? 0);
  if (stunden <= 20) return 'ja';
  if (!nurSemesterferien && !(randzeiten && bis !== undefined)) return 'nein';
  if (bis === undefined) return (fall.ueber20 ?? []).length > 0 ? 'offen' : 'ja';
  const abhier = plusTage(letzterTag(bis, -12), 2);
  const tage = new Set<number>();
  for (const zeit of [{ von, bis }, ...(fall.ueber20 ?? [])]) {
    for (let n = nummer(zeit.von); n <= nummer(zeit.bis); n += 1) {
      if (n >= nummer(abhier) && n <= nummer(bis)) tage.add(n);
    }
  }
  return tage.size <= 182 ? 'ja' : 'nein';
}

// ---- The keys ---------------------------------------------------------------------------------------

/**
 * No entitlement to sick pay, reduced contribution: fixed in advance to less than ten weeks (§ 44 Abs. 2
 * Satz 1 Nr. 3 SGB V) — not next to a main job (GfR example 40).
 */
const ohneKrankengeld = ({ von, bis, neben }: Fall) =>
  bis !== undefined && dauer(von, bis) < 70 && neben?.art !== 'svpflichtig';

function uebergang(fall: Fall): Dreiwertig {
  // Added up with another job that is insured, not with a first Minijob next to this one (RS 4.2.2).
  const daneben = fall.neben?.art === 'svpflichtig' ? fall.neben.entgelt : 0;
  return hoechstens(plus(regelmaessigesEntgelt(fall), genau(daneben)), OBERGRENZE_UEBERGANG);
}
const mitUebergang = (fall: Fall, pgr: string, bgr: string): Schluessel[] => {
  const wert = uebergang(fall);
  return [
    ...(wert === 'nein' ? [] : [{ pgr, bgr, uebergang: '1' as const }]),
    ...(wert === 'ja' ? [] : [{ pgr, bgr, uebergang: '0' as const }]),
  ];
};

/** Insured like any employee; pupils of a general school are free in the AV (§ 27 Abs. 4 Satz 1 Nr. 1). */
function versicherungspflichtig(fall: Fall): Schluessel[] {
  const av = fall.person === 'schueler' && fall.schulart !== 'beruflich' ? '0' : '1';
  return mitUebergang(fall, '101', `${ohneKrankengeld(fall) ? '3' : '1'}1${av}1`);
}

/** § 249b, § 6 Abs. 1b SGB V/VI; in an internship nobody prescribes no flat RV (§ 172 Abs. 3 Satz 2 SGB VI). */
function minijob(fall: Fall): Schluessel {
  const frei = fall.art === 'praktikum' && fall.person === 'student' ? '0' : '5';
  // A later request frees from the month it arrives in, not from the start (§ 6 Abs. 3 SGB VI).
  const bgr = `${fall.privat ? '0' : '6'}${fall.rvBefreit === 'rechtzeitig' ? frei : '1'}00`;
  // Neither KV nor RV: only the accident insurance is left (GfR D 1).
  return { pgr: bgr === '0000' ? '190' : '109', bgr, uebergang: '0' };
}

const KURZFRISTIG: Schluessel = { pgr: '110', bgr: '0000', uebergang: '0' };

/** What a job is that is not short-term: a Minijob, a Werkstudent job, or insured. */
function sonst(fall: Fall): { richtig: Schluessel[]; offen: boolean } {
  const gering = hoechstens(regelmaessigesEntgelt(fall), geringfuegigkeitsgrenze(fall.von));
  // Two Minijobs are added up (§ 8 Abs. 2 SGB IV); the first one next to a main job is not.
  const zusammen =
    fall.neben?.art === 'minijob'
      ? und(
          gering,
          hoechstens(
            plus(regelmaessigesEntgelt(fall), genau(fall.neben.entgelt)),
            geringfuegigkeitsgrenze(fall.von),
          ),
        )
      : gering;
  const minijobs = zusammen === 'nein' ? [] : [minijob(fall)];
  if (zusammen === 'ja') return { richtig: minijobs, offen: false };
  const privileg = fall.person === 'student' ? werkstudentenprivileg(fall) : 'nein';
  const weitere = [
    ...(privileg === 'nein' ? [] : mitUebergang(fall, '106', '0100')),
    ...(privileg === 'ja' ? [] : versicherungspflichtig(fall)),
  ];
  return {
    richtig: [...minijobs, ...weitere],
    offen: zusammen === 'offen' || privileg === 'offen' || uebergang(fall) === 'offen',
  };
}

/**
 * A training or a prescribed internship before or after the studies: always insured, never a Minijob or
 * short-term (§ 7 Abs. 1 Satz 1 Nr. 1 SGB V), no Übergangsbereich (§ 20 Abs. 2 SGB IV). Up to 325 € the
 * employer bears all: 121 — also with a one-off payment above, not without any pay (DEÜV Anlage 2).
 */
function berufsausbildung(fall: Fall): Schluessel {
  const pgr = fall.art === 'ausbildung' ? '102' : '105';
  if (fall.entgelt === 0) return { pgr, bgr: '0110', uebergang: '0' };
  return {
    pgr: fall.entgelt <= GERINGVERDIENERGRENZE ? '121' : pgr,
    bgr: '1111',
    uebergang: '0',
  };
}

/** The common cases the owner named (CLAUDE.md and the labels of `commonCases`, 2026-12-25), as the labels say it. */
export function gewoehnlich(fall: Fall): Dreiwertig {
  const { art, person, neben, von, bis } = fall;
  const wenn = (bedingung: boolean): Dreiwertig => (bedingung ? 'ja' : 'nein');
  const gering = hoechstens(regelmaessigesEntgelt(fall), geringfuegigkeitsgrenze(von));
  const laenger = bis === undefined || bis > letzterTag(von, 3);
  if (gering !== 'nein' && fall.rvBefreit === 'spaeter') return 'nein';
  switch (art) {
    case 'aushilfe':
      return und(
        wenn(
          fall.entgelt > 0 &&
            (person === 'schueler' || person === 'student'
              ? neben === undefined
              : person === 'arbeitnehmer' && neben?.art === 'svpflichtig'),
        ),
        und(zeitgrenzeEingehalten(fall), nicht[berufsmaessig(fall)]),
      );
    case 'werkstudent':
      return wenn(
        fall.entgelt > 0 &&
          person === 'student' &&
          neben === undefined &&
          (fall.ueber20 ?? []).length === 0 &&
          (fall.nurSemesterferien === true || fall.wochenstunden <= 20),
      );
    case 'pflichtpraktikum':
      return wenn(person === 'student' && neben === undefined);
    case 'ausbildung':
      return wenn(
        fall.entgelt > GERINGVERDIENERGRENZE &&
          neben === undefined &&
          fall.privat !== true &&
          person !== 'student',
      );
    case 'minijob':
      return und(
        gering,
        wenn(
          fall.entgelt > 0 &&
            laenger &&
            (neben === undefined || (person === 'arbeitnehmer' && neben.art === 'svpflichtig')),
        ),
      );
    case 'festeStelle':
      return und(
        nicht[gering],
        wenn(
          neben === undefined &&
            fall.privat !== true &&
            person !== 'student' &&
            person !== 'schueler' &&
            laenger,
        ),
      );
    default:
      return 'nein';
  }
}

export function urteil(fall: Fall): Urteil {
  const { art, von, bis } = fall;
  const fest = (richtig: Schluessel): Urteil => ({
    richtig: [richtig],
    gewoehnlich: gewoehnlich(fall),
    unstaendig: false,
  });
  if (art === 'pflichtpraktikum' || art === 'schulpraktikum') {
    // Free whatever the pay, the hours and the length (RS A 3.3, C 3); the few days of a school internship
    // are part of the school and no job at all.
    return fest({ pgr: '190', bgr: '0000', uebergang: '0' });
  }
  if (art === 'ausbildung' || art === 'vorpraktikum') {
    return {
      ...fest(berufsausbildung(fall)),
      ...(fall.person === 'schueler'
        ? { pruefenErlaubt: 'Status „Schüler“ in einer Ausbildung: wohl der alte Status' }
        : {}),
    };
  }

  const kurzfristig = und(zeitgrenzeEingehalten(fall), nicht[berufsmaessig(fall)]);
  const { richtig: andere, offen: andereOffen } = sonst(fall);
  // Short-term and a Minijob at once: the employer may choose (GfR B 2.4).
  const minijobs = andere.filter(({ pgr }) => pgr === '109' || pgr === '190');
  const waehlbar = art === 'aushilfe' ? [] : minijobs;
  const ueberDreiMonate = art !== 'aushilfe' && bis !== undefined && bis > letzterTag(von, 3);
  // The working days of the answers are an estimate for the app: „prüfen“ is in order.
  const geschaetzt =
    ueberDreiMonate ||
    (art !== 'aushilfe' && fall.zeit.modell !== 'festeTage' && (fall.frueher ?? []).length > 0);
  const allgemein = {
    gewoehnlich: gewoehnlich(fall),
    unstaendig:
      kurzfristig === 'nein' &&
      !andere.some(({ pgr }) => pgr !== '101') &&
      bis !== undefined &&
      dauer(von, bis) < 7,
  };
  if (kurzfristig === 'nein') {
    return {
      richtig: andere,
      ...(andereOffen ? { offen: 'Entgelt oder Werkstudentenregel offen' } : {}),
      ...(geschaetzt && bis !== undefined
        ? { mitPruefen: [KURZFRISTIG], pruefenErlaubt: 'Arbeitstage nur geschätzt' }
        : {}),
      ...(ohneKrankengeld(fall)
        ? {
            pruefenErlaubt:
              'KV 3 unter zehn Wochen: die Beispiele der GfR sind uneins (4b, 45, 48)',
          }
        : {}),
      ...allgemein,
    };
  }
  if (kurzfristig === 'ja') {
    return {
      richtig: [KURZFRISTIG, ...waehlbar],
      ...(geschaetzt
        ? { mitPruefen: andere, pruefenErlaubt: 'kurzfristig nur nach den Arbeitstagen' }
        : {}),
      ...allgemein,
    };
  }
  const nurGeschaetzt = geschaetzt && zeitgrenzeEingehalten(fall) === 'offen';
  return {
    richtig: [KURZFRISTIG, ...andere],
    // A Minijob is right either way; days that are only estimated lie about the limit (CLAUDE.md, as above).
    ...(nurGeschaetzt || waehlbar.length === andere.length
      ? { pruefenErlaubt: 'Arbeitstage oder Berufsmäßigkeit offen' }
      : {
          offen: widerspruch(fall)
            ? 'genannte Arbeitstage passen nicht zur Arbeitszeit'
            : 'kurzfristig oder nicht',
        }),
    ...allgemein,
  };
}
