// Cases around regular work for the reference calculator (svRechner.ts): drawn from a seed, so every run
// sees the same ones, and put where defects sit — the pay is chosen so that it meets a limit once some
// of its parts are counted and others are not. Also the way a case is answered in the form, and how a
// failing case is shrunk. Fictitious data.
import type { Answers } from '../support/svCase';
import {
  addMonths,
  monthsOf,
  sumOf,
  ragDay,
  ragMonths,
  type Allowance,
  type Benefit,
  type Case,
  type Contract,
  type OtherJob,
} from './svRechner';

// ---- the answers ----

const euro = (cents: number) => (cents / 100).toFixed(2);
const row = <T>(list: readonly T[], of: (entry: T) => Answers): Answers[] =>
  list.map((entry, i) => ({ rowId: `r${i + 1}`, ...of(entry) }));
const present = (answers: Record<string, unknown>): Answers =>
  Object.fromEntries(Object.entries(answers).filter(([, value]) => value !== undefined));

/** Whether the form asks for the Regelaltersgrenze: births for which it depends on the start. */
export const ragAsked = (born: string) => born > '1959-11-02' && born <= '1961-07-01';

export function personOf(c: Case): Answers {
  const ragYes = ragAsked(c.born) ? c.ragAnswer === 'ja' : c.born <= '1959-11-02';
  const free = ragYes && c.pension !== undefined;
  const working = [
    'sonstiges',
    'selbstaendig',
    'arbeitnehmer',
    'schulende',
    'haushalt',
    'arbeitslos',
    'studienbewerber',
  ];
  return present({
    geburtsdatum: c.born,
    status: c.status,
    ragErreicht: c.ragAnswer,
    grundsicherung: working.includes(c.status) ? false : undefined,
    elternzeitAnderswo: c.status === 'arbeitnehmer' ? false : undefined,
    schulart: c.status === 'schueler' ? 'allgemein' : undefined,
    schulendeDatum: c.status === 'schulende' ? '2025-07-31' : undefined,
    planNachSchule: ['schulende', 'studienbewerber'].includes(c.status) ? 'arbeit' : undefined,
    ...(c.status === 'student'
      ? { studienArt: 'vollzeit', urlaubssemester: false, fachsemester: '5', ueber20hJahr: false }
      : {}),
    ...(c.status === 'arbeitslos'
      ? {
          leistungArbeitslos: c.arbeitslosengeld === true ? 'arbeitslosengeld' : 'keine',
          arbeitsuchendSeit: '2025-11-01',
        }
      : {}),
    ...(c.status === 'selbstaendig' ? { selbstHauptberuf: true, selbstStunden: '40' } : {}),
    ...(c.status === 'sonstiges' ? { situationSonstiges: 'Weltreise' } : {}),
    bezugRente: c.pension !== undefined,
    rentenart: c.pension === undefined ? undefined : 'altersvoll',
    renteSeit: c.pension,
    rvVerzicht: free ? (c.waiver ?? 'nein') : undefined,
    rvNieVersichert: ragYes && !free ? 'nein' : undefined,
    artLautVereinbarung: c.agreed,
    ...(c.agreed === 'unbekannt'
      ? {
          vorbeschJahr: false,
          ruhendeBeschaeftigung: c.status === 'arbeitnehmer' ? 'nein' : undefined,
        }
      : {}),
    rvBefreiungWunsch: c.agreed !== 'festeStelle' && !free ? (c.exemption ?? 'nein') : undefined,
    weitereBeschaeftigung: c.others.length > 0,
    weitereJobs:
      c.others.length === 0
        ? undefined
        : row(c.others, (job) =>
            present({
              jobArbeitgeber: 'Beispiel GmbH',
              jobArt: job.kind,
              jobSeit: job.since,
              jobBefristetBis: job.until,
              jobEntgeltMonat: euro(job.pay),
              jobRvBefreit: job.kind === 'minijob' ? 'nein' : undefined,
            }),
          ),
    krankenversicherung: c.health,
    ...(c.health === 'privat' && (c.agreed !== 'minijob' || c.others.length > 0)
      ? { pkvBestand2002: 'nein', pkvBestand2026: c.stock ?? 'nein' }
      : {}),
    ...(c.health === 'privat' && c.agreed !== 'minijob'
      ? { gkvLetzte5Jahre: 'ja', kvBefreiung: 'nein' }
      : {}),
    versorgungswerk: c.versorgungswerk === true ? 'befreit' : 'nein',
  });
}

const WEEKDAYS = ['mo', 'di', 'mi', 'do', 'fr'];
/** The agreed working time, in the words of its model. */
function workingTime({ hours, per, days, model }: Case): Answers {
  if (per === 'jahr') {
    return {
      agArbeitszeitmodell: 'jahresarbeitszeit',
      agJahresstunden: hours.toFixed(2),
      agArbeitstageJahr: String(days * 52),
    };
  }
  if (per === 'monat') {
    return {
      agArbeitszeitmodell: 'monatsstunden',
      agMonatsstunden: hours.toFixed(2),
      agArbeitstageProWoche: days.toFixed(1),
    };
  }
  if (model === 'festeTage') {
    // The first day takes what does not divide.
    const each = Math.floor((hours / days) * 100) / 100;
    const fixed = WEEKDAYS.slice(0, days);
    return {
      agArbeitszeitmodell: model,
      agArbeitstageFest: fixed,
      ...Object.fromEntries(
        fixed.map((day, i) => [
          `agStd${day.charAt(0).toUpperCase()}${day.slice(1)}`,
          (i === 0 ? hours - each * (days - 1) : each).toFixed(2),
        ]),
      ),
    };
  }
  if (model === 'schicht') {
    return {
      agArbeitszeitmodell: model,
      agZyklusWochen: '3',
      agArbeitstageZyklus: String(days * 3),
      agStundenZyklus: (hours * 3).toFixed(2),
    };
  }
  if (model === 'abruf') {
    return {
      agArbeitszeitmodell: model,
      agAbrufWochenstunden: hours.toFixed(2),
      agAbrufGrenze: 'keine',
    };
  }
  return {
    agArbeitszeitmodell: model ?? 'wechselnd',
    agWochenstunden: hours.toFixed(2),
    agArbeitstageProWoche: days.toFixed(1),
  };
}

/** The pay: a fixed amount, or what is expected of a wage by the hour, by results or of a flat amount. */
function payOf({ pay, wage, flat }: Case): Answers {
  if (wage === undefined && flat === undefined) {
    return { agEntgeltArt: 'monatsentgelt', agMonatsentgelt: euro(pay) };
  }
  return {
    ...(wage !== undefined
      ? { agEntgeltArt: 'stundenlohn', agStundenlohn: euro(wage) }
      : flat === 'pauschale'
        ? { agEntgeltArt: 'pauschale', agPauschale: euro(pay) }
        : { agEntgeltArt: 'leistungslohn', agLeistungslohn: '2,50 € je Stück' }),
    agErwartetMonat: euro(pay),
  };
}

export function employerOf(c: Case): Answers {
  const papers = [
    ...(c.exemptionPaper === undefined ? [] : ['rvBefreiung']),
    ...(c.waiverPaper === undefined ? [] : ['rvVerzicht']),
  ];
  return present({
    agAnlass: c.change ? 'aenderung' : 'neueinstellung',
    agErsteintritt: c.change ? '2022-04-01' : undefined,
    agBeschaeftigungsbeginn: c.start,
    ...(c.contractBefore === undefined
      ? {}
      : {
          agVertragsbeginnAbweichend: true,
          agVertragsbeginn: addMonths(c.start, 0, -c.contractBefore),
        }),
    ...payOf(c),
    agEinmalzahlungen:
      c.oneOffs.length === 0
        ? undefined
        : row(c.oneOffs, ({ amount, claim, month }) => ({
            ezArt: 'weihnachtsgeld',
            ezBetrag: euro(amount),
            ezMonat: String(month).padStart(2, '0'),
            ezAnspruch: claim,
          })),
    agUeberJaeg: c.overLimit,
    agFirmenzahler: c.overLimit ? (c.payer ?? 'unbekannt') : undefined,
    agBeschaeftigungsart: c.kind,
    agBefristet: c.end !== undefined,
    agBefristungsart: c.end === undefined ? undefined : 'kalender',
    agBefristetBis: c.end,
    agArbeitszeitform: c.fullTime ? 'vollzeit' : 'teilzeit',
    ...workingTime(c),
    agZuschlaege:
      c.allowances.length === 0
        ? undefined
        : row(c.allowances, ({ kind, percent }) => ({ zuArt: kind, zuSatz: `${percent} %` })),
    ...(c.vwl === undefined
      ? {}
      : { agVwl: true, agVwlArbeitgeber: euro(c.vwl), agVwlSparrate: euro(c.vwl) }),
    agBav: c.bav,
    agBavVertraege:
      c.contracts.length === 0
        ? undefined
        : row(c.contracts, ({ way, sum, subsidy }) =>
            present({
              bavWeg: way,
              bavBeitrag: euro(sum),
              bavZuschuss: subsidy === undefined ? undefined : euro(subsidy),
            }),
          ),
    agSachbezuege:
      c.benefits.length === 0
        ? undefined
        : row(c.benefits, ({ kind, amount }) =>
            present({ sbArt: kind, sbBetrag: amount === undefined ? undefined : euro(amount) }),
          ),
    agWeitereBezuege: c.more === undefined ? undefined : `Zulage ${euro(c.more)} € im Monat`,
    agUnterlagen: papers.length === 0 ? undefined : papers,
    agRvBefreiungEingang: c.exemptionPaper,
    agRvVerzichtEingang: c.waiverPaper,
  });
}

// ---- drawing cases ----

const COMMON_BIRTH = '1988-04-12';

/** mulberry32: small, seeded, the same everywhere. */
function randomOf(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Family =
  | 'festeStelle'
  | 'ueberJaeg'
  | 'minijob'
  | 'stelleNebenMinijob'
  | 'minijobNebenStelle'
  | 'rentner'
  | 'rentnerMinijob';
export const FAMILIES: readonly Family[] = [
  'festeStelle',
  'ueberJaeg',
  'minijob',
  'stelleNebenMinijob',
  'minijobNebenStelle',
  'rentner',
  'rentnerMinijob',
];

export function drawCase(family: Family, seed: number): Case {
  const random = randomOf(seed * 7919 + FAMILIES.indexOf(family) * 104_729);
  const chance = (p: number) => random() < p;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const whole = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));

  const start = pick([
    '2026-01-01',
    '2026-03-01',
    '2026-06-15',
    '2026-12-01',
    '2027-01-01',
    '2027-08-01',
  ]);
  const next = start.startsWith('2027');
  const mini = next ? 633_00 : 603_00;
  const jaeg = next ? 7_012_50 : 6_450_00;
  const isMini =
    family === 'minijob' || family === 'minijobNebenStelle' || family === 'rentnerMinijob';

  // The parts of the pay, mostly none or one of them; now and then a short job in which one-off payments
  // and the vermögenswirksame Leistungen pass the limit only together.
  const twofold = isMini && chance(0.06);
  // Or both pay into the bAV, the employer's share is not stated, and it meets the VL or a main job.
  const openShare = !twofold && chance(0.04);
  const oneOffs =
    twofold || chance(0.35)
      ? Array.from({ length: whole(1, 2) }, () => ({
          amount: pick([60_00, 300_00, 600_00, 1_200_00, 2_500_00]),
          claim: twofold || chance(0.75),
          month: whole(1, 12),
        }))
      : [];
  const vwl =
    twofold || (openShare && chance(0.7)) || chance(0.2)
      ? pick([6_65, 20_00, 26_59, 40_00])
      : undefined;
  const hourly = chance(0.3);
  const flat = !hourly && chance(0.08) ? pick(['leistungslohn', 'pauschale'] as const) : undefined;
  const allowances = chance(0.15)
    ? [
        {
          kind: pick<Allowance>([
            'nacht',
            'sonntag',
            'feiertag',
            'ueberstunden',
            'schicht',
            'erschwernis',
            'sonstige',
          ]),
          percent: pick([5, 10, 25]),
        },
      ]
    : [];
  const benefits = chance(0.15)
    ? [
        chance(0.3)
          ? { kind: pick<Benefit>(['dienstwagen', 'ticket', 'dienstrad', 'sonstige']) }
          : {
              kind: pick<Benefit>([
                'ticket',
                'gutscheine',
                'essen',
                'dienstrad',
                'kita',
                'fahrtkosten',
                'internet',
                'sonstige',
              ]),
              amount: pick([30_00, 50_00, 63_00, 100_00]),
            },
      ]
    : [];
  const more = chance(0.08) ? pick([25_00, 100_00]) : undefined;
  const withBav = openShare || chance(0.2);
  const contracts: Contract[] = withBav
    ? Array.from({ length: !openShare && chance(0.2) ? 2 : 1 }, () => {
        const sum = openShare
          ? pick([40_00, 100_00])
          : pick([40_00, 100_00, 200_00, 338_00, 400_00]);
        return {
          way: pick<Contract['way']>([
            'direktversicherung',
            'pensionskasse',
            'pensionsfonds',
            'unterstuetzungskasse',
            'direktzusage',
          ]),
          sum,
          ...(!openShare && chance(0.8) ? { subsidy: Math.round(sum * pick([0, 0.15, 0.5])) } : {}),
        };
      })
    : [];
  const bav = openShare
    ? 'beides'
    : withBav
      ? pick(['arbeitgeber', 'umwandlung', 'beides'] as const)
      : 'keine';

  // A term, whole months long; hours that fit the pay.
  const months = twofold
    ? pick([4, 5, 6, 9])
    : chance(0.2)
      ? pick([2, 3, 4, 5, 6, 9, 12, 18])
      : undefined;
  const term = months === undefined ? { start } : { start, end: addMonths(start, months, -1) };
  const days = pick([1, 2, 3, 5, 5, 5]);

  // The pay: at a limit once some of the parts are counted, or anywhere.
  const limit = isMini
    ? mini
    : family === 'ueberJaeg'
      ? pick(next ? [jaeg, jaeg, 6_712_50] : [jaeg])
      : pick([mini, 2_000_00, 2_000_00, family === 'rentner' ? mini : jaeg]);
  const counted =
    (chance(0.5) ? 0 : (vwl ?? 0)) +
    (chance(0.5)
      ? 0
      : oneOffs.reduce((sum, { amount, claim }) => sum + (claim || chance(0.3) ? amount : 0), 0) /
        (chance(0.7) ? 12 : monthsOf(term))) +
    (chance(0.5) ? 0 : (benefits[0]?.amount ?? 0) + (more ?? 0)) -
    (chance(0.5)
      ? 0
      : contracts.reduce((sum, { sum: all, subsidy }) => sum + all - (subsidy ?? 0), 0));
  const converted = contracts.reduce((sum, { sum: all }) => sum + all, 0);
  const step = isMini
    ? pick([0, 0, 0, 1, -1, -10_00, -100_00])
    : pick([0, 1, 1, -1, 15_00, 25_00, 60_00, 400_00]);
  const anywhere = isMini
    ? pick([150_00, 400_00, 520_00, mini])
    : pick(family === 'ueberJaeg' ? [6_800_00, 8_000_00] : [900_00, 1_500_00, 2_600_00, 4_200_00]);
  const once = sumOf(oneOffs);
  // Below the limit by less than the open share and the VL add together.
  const pay = openShare
    ? limit + converted - (vwl ?? 0) - pick([1, 5_00, 20_00, converted])
    : twofold
      ? Math.max(100_00 + converted, Math.floor(mini - once / monthsOf(term)) - pick([0, 1, 4_00]))
      : chance(0.8)
        ? Math.max(
            100_00 + converted,
            Math.floor((limit - counted) / (allowances.length > 0 ? pick([1, 1.1, 1.25]) : 1)) +
              step,
          )
        : anywhere + converted;
  const least = next ? 14_60 : 13_90;
  const wage = hourly ? pick([least, 15_00, 18_50, 27_00]) : undefined;
  const per = pick(['woche', 'woche', 'woche', 'monat', 'jahr'] as const);
  // Just what the pay covers at this wage, or a usual part of a week below it.
  const covered = pay / (wage ?? least);
  const usual = pick(isMini ? [5, 8, 10, 12] : [15, 20, 30, 35, 40]) * pick([13 / 3, 4.33]);
  // Now and then more hours than the pay covers.
  // Or, in a Minijob, to the cent what the limit allows.
  const aMonth =
    isMini && chance(hourly ? 0.35 : 0.06)
      ? Math.max(mini - sumOf(oneOffs.filter(({ claim }) => claim)) / 12, pay) / (wage ?? least)
      : Math.min(wage === undefined ? usual : Infinity, covered) + (chance(0.08) ? 6 : 0);
  const hours =
    per === 'woche'
      ? Math.min(48, Math.max(1, Math.floor(((aMonth * 3) / 13) * 4) / 4))
      : Math.min(208, Math.max(4, Math.floor(aMonth * 100) / 100)) * (per === 'jahr' ? 12 : 1);

  const byWeek = per === 'woche' && hours / days <= 12 && chance(0.5);
  const model = byWeek
    ? pick(['festeTage', 'festeTage', 'schicht', 'abruf', 'gleitzeit', 'vertrauen'] as const)
    : undefined;

  const pensioner = family === 'rentner' || family === 'rentnerMinijob';
  let born = COMMON_BIRTH;
  if (pensioner || chance(0.08)) {
    const year = pick([1955, 1958, 1959, 1960, 1961, 1962]);
    born = `${year}-${String(whole(1, 12)).padStart(2, '0')}-${pick(['01', '02', '15', '28'])}`;
    if (chance(0.5)) {
      // The Regelaltersgrenze within the months around the start.
      for (const guess of [
        ragMonths('1959-06-01'),
        ragMonths('1960-06-01'),
        ragMonths('1961-06-01'),
      ]) {
        const birthday = addMonths(start, whole(-2, 2) - guess, whole(-2, 2));
        if (ragMonths(birthday) === guess) born = birthday;
      }
    }
  }
  const isReached = ragDay(born) <= start;
  const ragAnswer = !ragAsked(born)
    ? undefined
    : chance(0.05)
      ? 'unbekannt'
      : isReached !== chance(pensioner ? 0.08 : 0.25)
        ? 'ja'
        : 'nein';
  const pension = pensioner ? addMonths(start, -whole(1, 20), 0).slice(0, 8) + '01' : undefined;
  const ragYes = ragAsked(born) ? ragAnswer === 'ja' : born <= '1959-11-02';
  const waiverPaper = pensioner && ragYes && chance(0.05) ? start : undefined;

  const otherKind: OtherJob['kind'] = family === 'stelleNebenMinijob' ? 'minijob' : 'svpflichtig';
  const other = (): OtherJob => ({
    kind: otherKind,
    pay:
      otherKind === 'minijob'
        ? pick([100_00, 300_00, mini, 603_00, chance(0.2) ? mini + 1 : mini - 50_00])
        : pick([
            1_500_00,
            1_990_00,
            3_000_00,
            jaeg - 100_00,
            jaeg + 100_00,
            chance(0.3) ? 500_00 : 2_800_00,
          ]),
    since: chance(0.05) ? addMonths(start, 1) : chance(0.2) ? start : '2023-02-01',
    ...(chance(0.08) ? { until: addMonths(start, 0, pick([-1, 0, 40])) } : {}),
  });
  const others =
    family === 'stelleNebenMinijob' || family === 'minijobNebenStelle'
      ? Array.from({ length: chance(0.06) ? 2 : 1 }, other)
      : pensioner && chance(family === 'rentner' ? 0.3 : 0.1)
        ? [
            {
              ...other(),
              kind: family === 'rentner' ? ('minijob' as const) : otherKind,
              pay: 300_00,
            },
          ]
        : [];

  const status = pensioner
    ? pick(['ruhestand', 'ruhestand', 'arbeitnehmer', 'haushalt'])
    : family === 'minijobNebenStelle' || family === 'stelleNebenMinijob'
      ? 'arbeitnehmer'
      : family === 'minijob'
        ? pick(['arbeitnehmer', 'schueler', 'student', 'studienbewerber', 'haushalt', 'arbeitslos'])
        : pick(['arbeitnehmer', 'arbeitnehmer', 'haushalt', 'schulende', 'arbeitslos']);
  const odd = chance(0.02) ? pick(['sonstiges', 'selbstaendig']) : undefined;
  if (status === 'schueler') born = '2008-09-20';
  if (status === 'student' || status === 'studienbewerber') born = '2004-02-11';
  const privat = chance(family === 'ueberJaeg' ? 0.5 : isMini && !pensioner ? 0.2 : 0.04);
  const over = pay * 12 > (privat && next ? 80_550_00 : jaeg * 12);
  const overLimit = chance(0.12) ? !over : over;
  const agreed = chance(0.03)
    ? ('unbekannt' as const)
    : (chance(0.06) ? !isMini : isMini)
      ? ('minijob' as const)
      : ('festeStelle' as const);
  const free = ragYes && pensioner;
  const exemption =
    agreed !== 'festeStelle' && !free
      ? pick(['nein', 'nein', 'ja', 'ja', chance(0.1) ? 'schonBefreit' : 'nein'] as const)
      : undefined;
  const paper = isMini && !free && chance(exemption === 'ja' ? 0.8 : 0.05);

  const drawn: Case = {
    ...term,
    days,
    hours: Number(hours.toFixed(2)),
    per,
    ...(model === undefined ? {} : { model }),
    // Hours a month mean the same week whether they come from 13 : 3 or from 4,33 weeks.
    fullTime: (per === 'woche' ? hours : hours / 4.33 / (per === 'jahr' ? 12 : 1)) >= 34.999,
    change: chance(0.1),
    born: ragAsked(born) || ragAnswer === undefined ? born : COMMON_BIRTH,
    status: odd ?? status,
    ...(odd === undefined && status === 'arbeitslos' ? { arbeitslosengeld: chance(0.6) } : {}),
    kind: chance(0.02) ? 'pruefen' : isMini ? 'minijob' : 'svpflichtig',
    agreed,
    pay,
    ...(wage === undefined ? {} : { wage }),
    ...(flat === undefined ? {} : { flat }),
    oneOffs,
    allowances,
    benefits,
    ...(more === undefined ? {} : { more }),
    ...(vwl === undefined ? {} : { vwl }),
    bav,
    contracts,
    others,
    health: privat ? 'privat' : chance(0.02) ? 'keine' : 'gesetzlich',
    ...(privat && (agreed !== 'minijob' || others.length > 0)
      ? { stock: pick(['nein', 'nein', 'ja', 'unbekannt'] as const) }
      : {}),
    overLimit,
    ...(overLimit
      ? {
          payer: privat
            ? chance(0.9)
              ? ('nichtFreiwillig' as const)
              : ('firmenzahler' as const)
            : pick([
                'firmenzahler',
                'firmenzahler',
                'selbstzahler',
                'nichtFreiwillig',
                'unbekannt',
              ] as const),
        }
      : {}),
    ...(pension === undefined ? {} : { pension: chance(0.04) ? addMonths(start, 1) : pension }),
    ...(ragAnswer === undefined || !ragAsked(born) ? {} : { ragAnswer }),
    ...(free ? { waiver: chance(0.05) ? ('ja' as const) : ('nein' as const) } : {}),
    ...(waiverPaper === undefined ? {} : { waiverPaper }),
    ...(exemption === undefined ? {} : { exemption }),
    ...(paper ? { exemptionPaper: addMonths(start, chance(0.15) ? 1 : 0, 10) } : {}),
    ...(chance(0.02) ? { versorgungswerk: true } : {}),
  };
  // Only a new job is asked whether its contract begins before the first working day.
  return !drawn.change && chance(0.15) ? { ...drawn, contractBefore: pick([1, 2, 14]) } : drawn;
}

// ---- shrinking ----

/** Nobody converts more than the pay. */
export const isSensible = (c: Case) =>
  c.pay >= 100_00 + c.contracts.reduce((total, { sum }) => total + sum, 0);

const without = <K extends keyof Case>(c: Case, ...keys: K[]): Case => {
  const less = { ...c };
  for (const key of keys) Reflect.deleteProperty(less, key);
  return less;
};

/** Steps that make a case simpler, the greatest first; a step that does not apply changes nothing. */
export const SIMPLER: readonly ((c: Case) => Case)[] = [
  (c) => ({ ...c, oneOffs: [] }),
  (c) => ({ ...c, oneOffs: c.oneOffs.slice(0, 1) }),
  (c) => ({ ...c, oneOffs: c.oneOffs.slice(-1) }),
  (c) => ({ ...c, allowances: [] }),
  (c) => ({ ...c, benefits: [] }),
  (c) => ({ ...c, bav: 'keine', contracts: [] }),
  (c) => ({ ...c, contracts: c.contracts.slice(0, 1) }),
  (c) => ({ ...c, contracts: c.contracts.slice(-1) }),
  ...(
    [
      'vwl',
      'more',
      'end',
      'contractBefore',
      'exemptionPaper',
      'waiverPaper',
      'versorgungswerk',
      'wage',
      'flat',
      'model',
    ] as const
  ).map((key) => (c: Case) => without(c, key)),
  (c) => ({ ...c, others: [] }),
  (c) => ({ ...c, others: c.others.slice(0, 1) }),
  (c) => ({ ...c, others: c.others.slice(-1) }),
  (c) => ({ ...c, others: c.others.map(({ kind, pay }) => ({ kind, pay, since: '2023-02-01' })) }),
  (c) => ({ ...c, change: false }),
  (c) => without({ ...c, status: 'arbeitnehmer' }, 'arbeitslosengeld'),
  (c) => (c.pension === undefined ? { ...without(c, 'ragAnswer'), born: COMMON_BIRTH } : c),
  (c) => without({ ...c, health: 'gesetzlich' }, 'stock'),
  (c) => (c.kind === 'pruefen' ? { ...c, kind: 'svpflichtig' } : c),
  (c) => (c.kind === 'svpflichtig' ? without({ ...c, agreed: 'festeStelle' }, 'exemption') : c),
  (c) => (c.exemption === undefined ? c : { ...c, exemption: 'nein' }),
  (c) => without({ ...c, overLimit: false }, 'payer'),
  (c) => ({ ...c, days: 5 }),
  (c) => ({ ...c, start: '2026-01-01' }),
  ...[40, 20, 10].map((hours) => (c: Case) => ({
    ...c,
    hours,
    per: 'woche' as const,
    fullTime: hours === 40,
  })),
  ...[100_00, 10_00, 1_00].flatMap((unit) => [
    (c: Case) => ({ ...c, pay: Math.floor(c.pay / unit) * unit }),
    (c: Case) => ({ ...c, pay: Math.ceil(c.pay / unit) * unit }),
  ]),
];
