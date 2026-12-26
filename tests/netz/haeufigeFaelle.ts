// Questionnaires of the common cases (`commonCases` of the Personalfragebogen) for the net of pairs
// (haeufigePaare.test.ts): drawn from a seed, every answer that fits a common case in play, amounts and times
// clear of every limit. The keys they must give stand in `soll`, written from the law and not from the rule
// tables of the form. Fictitious data.
//
// Sources: §§ 8, 20 SGB IV; §§ 5, 6, 8, 243, 249b SGB V; §§ 5, 6, 172 SGB VI; §§ 27, 28 SGB III; § 20 SGB XI;
// DEÜV Anlage 2 (Personengruppen), 5 (Tätigkeitsschlüssel) and 16; Geringfügigkeits-Richtlinien 2026.
import type { Answers } from '../support/svCase';
import type { Dice } from './zufall';

export interface Drawn {
  /** The common case, by its id in the form. */
  fall: string;
  person: Answers;
  arbeitgeber: Answers;
}

interface Common {
  art: 'svpflichtig' | 'minijob' | 'kurzfristig' | 'ausbildung' | 'werkstudent' | 'praktikum';
  /** What the person calls it. */
  vereinbart: string;
  status: readonly string[];
  /** Paid above the Jahresarbeitsentgeltgrenze. */
  ueberJaeg?: true;
  vollrente?: true;
  /** Taken up out of the Arbeitslosengeld, in full or in part time. */
  arbeitslosengeld?: 'vollzeit' | 'teilzeit';
  /** Always next to a main job; else a feste Stelle may stand next to a Minijob. */
  nebenHauptjob?: true;
}
/** What marks each common case of the form. */
export const COMMON: Readonly<Record<string, Common>> = {
  festeStelle: {
    art: 'svpflichtig',
    vereinbart: 'festeStelle',
    status: ['arbeitnehmer', 'schulende', 'haushalt', 'arbeitslos'],
  },
  festeStelleNachArbeitslosengeld: {
    art: 'svpflichtig',
    vereinbart: 'festeStelle',
    status: ['arbeitnehmer', 'haushalt', 'arbeitslos'],
    arbeitslosengeld: 'teilzeit',
  },
  festeStelleVollzeitNachArbeitslosengeld: {
    art: 'svpflichtig',
    vereinbart: 'festeStelle',
    status: ['arbeitnehmer', 'haushalt', 'arbeitslos'],
    arbeitslosengeld: 'vollzeit',
  },
  festeStelleUeberJaeg: {
    art: 'svpflichtig',
    vereinbart: 'festeStelle',
    status: ['arbeitnehmer', 'haushalt', 'arbeitslos'],
    ueberJaeg: true,
  },
  minijob: {
    art: 'minijob',
    vereinbart: 'minijob',
    status: [
      'arbeitnehmer',
      'schueler',
      'schulende',
      'student',
      'studienbewerber',
      'haushalt',
      'arbeitslos',
      'ruhestand',
    ],
  },
  minijobNebenHauptjob: {
    art: 'minijob',
    vereinbart: 'minijob',
    status: ['arbeitnehmer'],
    nebenHauptjob: true,
  },
  aushilfe: {
    art: 'kurzfristig',
    vereinbart: 'aushilfe',
    status: ['schueler', 'student', 'arbeitnehmer'],
  },
  ausbildung: {
    art: 'ausbildung',
    vereinbart: 'ausbildung',
    status: ['arbeitnehmer', 'schueler', 'schulende', 'studienbewerber', 'haushalt', 'arbeitslos'],
  },
  werkstudent: { art: 'werkstudent', vereinbart: 'werkstudent', status: ['student'] },
  pflichtpraktikum: { art: 'praktikum', vereinbart: 'praktikum', status: ['student'] },
  altersrentnerFesteStelle: {
    art: 'svpflichtig',
    vereinbart: 'festeStelle',
    status: ['ruhestand', 'arbeitnehmer', 'haushalt'],
    vollrente: true,
  },
  altersrentnerMinijob: {
    art: 'minijob',
    vereinbart: 'minijob',
    status: ['ruhestand', 'arbeitnehmer', 'haushalt'],
    vollrente: true,
  },
};

const WEEKDAYS = ['mo', 'di', 'mi', 'do', 'fr'] as const;
const HOURS_OF = { mo: 'agStdMo', di: 'agStdDi', mi: 'agStdMi', do: 'agStdDo', fr: 'agStdFr' };
const two = (n: number) => n.toFixed(2);

/** The working time, `hours` a week on `days` days, in the words of every model but Altersteilzeit. */
function workingTime(model: string, hours: number, days: number): Answers {
  const on = WEEKDAYS.slice(0, days);
  return {
    agArbeitszeitmodell: model,
    agArbeitstageFest: on,
    ...Object.fromEntries(on.map((day) => [HOURS_OF[day], two(hours / days)])),
    agWochenstunden: two(hours),
    agArbeitstageProWoche: String(days),
    agZyklusWochen: '2',
    agArbeitstageZyklus: String(days * 2),
    agStundenZyklus: two(hours * 2),
    agMonatsstunden: two((hours * 13) / 3),
    agJahresstunden: two(hours * 52),
    agArbeitstageJahr: String(days * 45),
    agAbrufWochenstunden: two(hours),
    agArbeitszeitAnderes: 'nach Absprache',
  };
}

const MODELS = [
  'festeTage',
  'wechselnd',
  'schicht',
  'monatsstunden',
  'jahresarbeitszeit',
  'abruf',
  'gleitzeit',
  'vertrauen',
  'anderes',
];
const YES_NO = [false, true];

/** Every answer such a person could give, also those the form does not ask then: they are left out there. */
export function draw(throws: Dice): Drawn {
  const one = <T>(items: readonly T[]): T => throws.one(items) as T;
  const [fall, common] = one(Object.entries(COMMON));
  const { art, vollrente = false, ueberJaeg = false, arbeitslosengeld } = common;
  const status = one(common.status);
  const year = one(['2026', '2027']);
  const start = `${year}-03-01`;
  // For the Altersvollrente: the Regelaltersgrenze long reached, reached between the two starts, not yet.
  const born = vollrente
    ? one(['1955-05-17', '1960-02-10', '1962-05-17'])
    : status === 'schueler'
      ? '2007-05-17'
      : ['student', 'studienbewerber', 'schulende'].includes(status)
        ? '2004-05-17'
        : one(['1990-05-17', '1961-06-10']);

  const fullTime =
    arbeitslosengeld === undefined
      ? ueberJaeg || (art !== 'minijob' && one(YES_NO))
      : arbeitslosengeld === 'vollzeit';
  // Pay a month: far from the Minijob limit, 2.000 € and the JAEG, whatever is converted into a pension.
  const pay = ueberJaeg
    ? 8000
    : {
        minijob: one([300, 500]),
        werkstudent: one([500, 1500]),
        ausbildung: 1200,
        praktikum: one([300, 500, 1500]),
        kurzfristig: one([500, 1500, 3000]),
        svpflichtig: fullTime ? 3000 : one([1500, 3000]),
      }[art];
  // At most 20 hours next to the lectures; the Minijob and small jobs never owe more than their pay.
  const days = art === 'minijob' ? 2 : fullTime ? 5 : 4;
  const hours =
    art === 'minijob' ? 4 : pay <= 500 ? 7 : fullTime && art !== 'werkstudent' ? 38 : 18;

  const change =
    art !== 'kurzfristig' && !ueberJaeg && arbeitslosengeld === undefined && throws.chance(25);
  const needy = arbeitslosengeld !== undefined || (art !== 'kurzfristig' && one(YES_NO));
  // Whoever takes a job up out of the Arbeitslosengeld is new there; a feste Stelle then is a case of its own.
  const benefit =
    arbeitslosengeld !== undefined
      ? 'arbeitslosengeld'
      : one(
          change || (art === 'svpflichtig' && !ueberJaeg)
            ? ['keine', 'grundsicherungsgeld']
            : ['keine', 'arbeitslosengeld', 'grundsicherungsgeld'],
        );
  const mainJob =
    common.nebenHauptjob === true || (art === 'kurzfristig' && status === 'arbeitnehmer');
  const other = mainJob || (art === 'svpflichtig' && one(YES_NO));
  const exemption = one(['nein', 'ja']);
  const farm = throws.chance(25);
  const limited = art === 'kurzfristig' || art === 'praktikum' || one(YES_NO);
  const months = art === 'kurzfristig' ? 1 : art === 'praktikum' ? 4 : 18;
  const end = new Date(Date.UTC(Number(year), 2 + months, 14)).toISOString().slice(0, 10);
  const purpose = !['kurzfristig', 'werkstudent', 'praktikum'].includes(art) && one(YES_NO);
  const bav = one(['keine', 'arbeitgeber', 'umwandlung', 'beides']);
  const privat =
    !vollrente && (ueberJaeg || !['svpflichtig', 'ausbildung'].includes(art)) && one(YES_NO);
  // Hours nobody can read from the model leave the 15 hours next to the Arbeitslosengeld open: a rare case.
  const models =
    benefit === 'arbeitslosengeld' && !fullTime
      ? MODELS.filter((model) => model !== 'anderes')
      : MODELS;

  return {
    fall,
    person: {
      geburtsdatum: born,
      ragErreicht: born === '1960-02-10' && year === '2027' ? 'ja' : 'nein',
      status,
      grundsicherung: needy,
      leistungArbeitslos: benefit,
      elternzeitAnderswo: false,
      ruhendeBeschaeftigung: 'nein',
      schulart: one(['allgemein', 'beruflich', 'kolleg', 'abendschule']),
      planNachSchule: one([
        'studium',
        'ausbildung',
        'schule',
        'freiwilligendienst',
        'wehrdienst',
        'arbeit',
        'offen',
      ]),
      studienArt: 'vollzeit',
      urlaubssemester: false,
      fachsemester: '5',
      ueber20hJahr: art !== 'werkstudent' && one(YES_NO),
      ueber20hZeiten: [
        {
          rowId: 'r1',
          ueber20hVon: `${Number(year) - 1}-08-01`,
          ueber20hBis: `${Number(year) - 1}-09-15`,
          ueber20hStunden: '30.00',
          ueber20hFerien: true,
        },
      ],
      bezugPension: false,
      bezugRente: vollrente || throws.chance(20),
      rentenart: vollrente ? 'altersvoll' : 'hinterbliebene',
      renteSeit: vollrente ? '2026-01-01' : '2020-01-01',
      rvVerzicht: 'nein',
      selbstLandwirtschaft: false,
      artLautVereinbarung: common.vereinbart,
      praktikumArt: 'pflicht',
      weitereBeschaeftigung: other,
      weitereJobs: [
        art === 'svpflichtig'
          ? { rowId: 'r1', jobArt: 'minijob', jobSeit: '2024-05-01', jobEntgeltMonat: '300.00' }
          : {
              rowId: 'r1',
              jobArt: 'svpflichtig',
              jobSeit: '2020-05-01',
              jobEntgeltMonat: '3000.00',
            },
      ].map((job) => ({
        ...job,
        jobArbeitgeber: 'Muster AG',
        jobStundenWoche: job.jobArt === 'minijob' ? '4.00' : '38.00',
      })),
      vorbeschJahr: one(YES_NO),
      vorbeschaeftigungen: [
        {
          rowId: 'r1',
          vbArbeitgeber: 'Muster AG',
          vbVon: `${year}-01-12`,
          vbBis: `${year}-01-23`,
          vbArt: 'kurzfristig',
          vbArbeitstage: '10',
          vbEntgeltMonat: '800.00',
        },
      ],
      krankenversicherung: privat ? 'privat' : 'gesetzlich',
      pkvBestand2002: 'nein',
      pkvBestand2026: one(['nein', 'ja', 'unbekannt']),
      gkvLetzte5Jahre: one(['ja', 'nein', 'teilweise']),
      kvBefreiung: 'nein',
      versorgungswerk: 'nein',
      rvBefreiungWunsch: exemption,
      schulabschluss: one(['ohne', 'hauptschule', 'mittlereReife', 'abitur', 'unbekannt']),
      berufsabschluss: one([
        'ohne',
        'berufsausbildung',
        'meister',
        'bachelor',
        'master',
        'promotion',
        'unbekannt',
      ]),
    },
    arbeitgeber: {
      agAnlass: change ? 'aenderung' : 'neueinstellung',
      agBeschaeftigungsbeginn: start,
      agVertragsbeginnAbweichend: false,
      agFrueherBeschaeftigt: false,
      agErsteintritt: '2024-02-01',
      agArbeitsortBundesland: 'NW',
      agLandwirtschaft: farm,
      agAuslandSvBetrieb: one(YES_NO),
      agSvAusland: false,
      agEntgeltArt:
        art === 'ausbildung' && one(YES_NO)
          ? 'ausbildungsverguetung'
          : one(['monatsentgelt', 'monatsentgelt', 'stundenlohn', 'leistungslohn', 'pauschale']),
      agMonatsentgelt: two(pay),
      agErwartetMonat: two(pay),
      agAusbildungsverguetung: [
        { rowId: 'r1', avJahr: '1', avBetrag: two(pay), avGueltigAb: start },
      ],
      agUeberJaeg: ueberJaeg,
      agFirmenzahler: one(['firmenzahler', 'selbstzahler', 'unbekannt']),
      agBeschaeftigungsart: art,
      agNurSemesterferien: one(YES_NO),
      agVorlesungszeitStunden: two(hours),
      agKurzfristigBis: end,
      agKurzfristigArbeitstage: '25',
      agRahmenvereinbarung: false,
      agPraktikumArt: 'pflichtStudium',
      agPraktikumBis: end,
      agAusserbetrieblich: false,
      agKldb: '71402',
      agBeziehung: farm ? 'keine' : one(['keine', 'keine', 'ehegatte', 'abkoemmling']),
      agArbeitnehmerueberlassung: one(YES_NO),
      agBefristet: limited,
      agBefristungsart: purpose ? 'zweck' : 'kalender',
      agBefristetBis: end,
      agArbeitszeitform: fullTime ? 'vollzeit' : 'teilzeit',
      ...workingTime(one(models), hours, days),
      agBav: bav,
      agBavVertraege: [
        {
          rowId: 'r1',
          bavWeg: 'direktversicherung',
          bavBeitrag: '40.00',
          ...(bav === 'beides' ? { bavZuschuss: '10.00' } : {}),
        },
      ],
      agUnterlagen: exemption === 'ja' ? ['rvBefreiung'] : [],
      // No later than today, whenever that is; before the start it counts from the start on.
      agRvBefreiungEingang: '2026-03-01',
    },
  };
}

export interface Soll {
  personengruppe: string;
  bgrKv: string;
  bgrRv: string;
  bgrAv: string;
  bgrPv: string;
  uebergangsbereich: string;
  /** The last four digits of the Tätigkeitsschlüssel. */
  tsSchule: string;
  tsAusbildung: string;
  tsUeberlassung: string;
  tsVertrag: string;
}

const SCHULE: Record<string, string> = {
  ohne: '1',
  hauptschule: '2',
  mittlereReife: '3',
  abitur: '4',
  unbekannt: '9',
};
const BERUF: Record<string, string> = {
  ohne: '1',
  berufsausbildung: '2',
  meister: '3',
  bachelor: '4',
  master: '5',
  promotion: '6',
  unbekannt: '9',
};

/** The keys of a questionnaire of `draw`, from its answers. */
export function soll({ person, arbeitgeber }: Drawn): Soll {
  const art = arbeitgeber['agBeschaeftigungsart'] as Common['art'];
  const pay = Number(arbeitgeber['agMonatsentgelt']);
  const gesetzlich = person['krankenversicherung'] === 'gesetzlich';
  const start = String(arbeitgeber['agBeschaeftigungsbeginn']);
  const pension = person['rentenart'] === 'altersvoll';
  // § 235 Abs. 2 SGB VI: born 1955 at 65 years and 9 months, 1960 at 66 and 4 (June 2026), 1962 at 66 and 8.
  const born = String(person['geburtsdatum']);
  const reached = born < '1956' || (born < '1961' && start > '2026-06-30');
  const keys = (group: string, digits: string, midi: boolean) => ({
    personengruppe: group,
    bgrKv: digits.charAt(0),
    bgrRv: digits.charAt(1),
    bgrAv: digits.charAt(2),
    bgrPv: digits.charAt(3),
    uebergangsbereich: midi ? '1' : '0',
  });
  const midi = pay > 633 && pay <= 2000;

  const sv = () => {
    // GfR B 2.3: fixed in advance, within three months, not berufsmäßig.
    if (art === 'kurzfristig') return keys('110', '0000', false);
    // § 6 Abs. 1 Nr. 3 SGB V, § 5 Abs. 3 SGB VI, § 27 Abs. 4 SGB III; DEÜV Anlage 2: 190.
    if (art === 'praktikum') return keys('190', '0000', false);
    // § 8 Abs. 1 Nr. 1 SGB IV: 13 % only for those insured by law (§ 249b SGB V); the exemption (§ 6 Abs. 1b
    // SGB VI) or the Vollrente after the Regelaltersgrenze (§ 172 Abs. 3 SGB VI) leave the employer's flat rate.
    if (art === 'minijob' || (art === 'werkstudent' && pay <= 633)) {
      const flat = (pension && reached) || person['rvBefreiungWunsch'] === 'ja';
      return keys('109', `${gesetzlich ? '6' : '0'}${flat ? '5' : '1'}00`, false);
    }
    if (art === 'werkstudent') return keys('106', '0100', midi);
    // § 20 Abs. 2 S. 3 SGB IV: never the Übergangsbereich.
    if (art === 'ausbildung') return keys('102', '1111', false);
    // § 243 SGB V: no Krankengeld next to a Vollrente; § 172 Abs. 1 SGB VI, § 28 Abs. 1 Nr. 1, § 346 Abs. 3 SGB III.
    if (pension) return reached ? keys('119', '3321', midi) : keys('120', '3111', midi);
    // § 6 Abs. 1 Nr. 1 SGB V: above the JAEG free from the first day of a new job.
    // Insured by choice, the PV stays (§ 20 Abs. 3 SGB XI), whoever pays: GfR 2026, example 26 with 0111.
    if (pay === 8000) {
      if (!gesetzlich) return keys('101', '0110', false);
      return keys('101', arbeitgeber['agFirmenzahler'] === 'selbstzahler' ? '0111' : '9111', false);
    }
    return keys('101', '1111', midi);
  };

  const fullTime = arbeitgeber['agArbeitszeitform'] === 'vollzeit';
  // DEÜV Anlage 5: a training and an internship always count as limited.
  const limited =
    art === 'ausbildung' || art === 'praktikum' || arbeitgeber['agBefristet'] === true;
  return {
    ...sv(),
    tsSchule: SCHULE[String(person['schulabschluss'])] ?? '',
    tsAusbildung: BERUF[String(person['berufsabschluss'])] ?? '',
    tsUeberlassung: arbeitgeber['agArbeitnehmerueberlassung'] === true ? '2' : '1',
    tsVertrag: limited ? (fullTime ? '3' : '4') : fullTime ? '1' : '2',
  };
}
