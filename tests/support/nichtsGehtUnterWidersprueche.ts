// Pairs of answers that cannot both be true, for part (c) of the net "no answer goes under"
// (tests/netz/nichtsGehtUnter.test.ts). What makes them contradictory is the law or the question itself.
import type { Answers, Cast } from './nichtsGehtUnter';
import {
  AUSTRITT,
  CASES,
  DIENSTWAGEN,
  EIGENBELEG,
  LOHNMELDUNG,
  nextTo,
  SEPA_MANDAT,
  SOFORTMELDUNG,
  STEUERFREIGABE,
  type CaseName,
} from './nichtsGehtUnterFaelle';

export interface Contradiction {
  name: string;
  /** Two answers of which at most one is true. */
  wrong: Cast;
  /** The same case without the contradiction: what is said there does not count as named. */
  right: Cast;
  /** The message must speak of it. */
  about: RegExp;
  /** Answers changed after everything in `wrong` was given: how the contradiction comes about. */
  later?: Cast;
  /** Why the mark of a rare case is all the app says; the mark must then come with it alone. */
  rare?: string;
}

/** A contradiction in the Personalfragebogen: the case with other answers, once untrue, once true. */
const pf = (
  name: string,
  kind: CaseName,
  about: RegExp,
  wrong: readonly [Answers, Answers],
  right: readonly [Answers, Answers] = [{}, {}],
  more: Pick<Contradiction, 'rare' | 'later'> = {},
): Contradiction => ({
  name,
  wrong: CASES[kind](...wrong),
  right: CASES[kind](...right),
  about,
  ...more,
});
/** The same, where only the mark of a rare case tells of it. */
const rare = (
  reason: string,
  ...[name, kind, wrong, right]: [
    string,
    CaseName,
    readonly [Answers, Answers],
    (readonly [Answers, Answers])?,
  ]
) => pf(name, kind, /^$/, wrong, right, { rare: reason });

/** What the person calls the employment → what the employer may call it without contradicting. */
const SAME_KIND: Readonly<Record<string, readonly string[]>> = {
  festeStelle: ['svpflichtig'],
  minijob: ['minijob'],
  aushilfe: ['kurzfristig'],
  ausbildung: ['ausbildung', 'dualesStudium'],
  praktikum: ['praktikum'],
  werkstudent: ['werkstudent'],
  freiwilligendienst: ['freiwilligendienst'],
  vorruhestand: ['vorruhestand'],
};
const KIND_OF: Readonly<Record<string, CaseName>> = {
  svpflichtig: 'feste',
  minijob: 'minijob',
  kurzfristig: 'aushilfe',
  ausbildung: 'ausbildung',
  dualesStudium: 'dualesStudium',
  praktikum: 'praktikum',
  werkstudent: 'werkstudent',
  freiwilligendienst: 'freiwilligendienst',
  vorruhestand: 'vorruhestand',
};
export const kindsApart = Object.entries(SAME_KIND).flatMap(([person, same]) =>
  Object.entries(KIND_OF)
    .filter(([employer]) => !same.includes(employer))
    .map(([employer, kind]) =>
      pf(`"${person}" is "${employer}" to the employer`, kind, /Art der Beschäftigung/, [
        { artLautVereinbarung: person },
        {},
      ]),
    ),
);

const RETIRED = { bezugRente: true, rentenart: 'altersvoll', status: 'ruhestand' };
/** The employer has the paper; the answers say there is nothing of the kind. */
const paper = (document: string, kind: CaseName, about: RegExp, answers: Answers = {}) =>
  pf(
    `the employer holds "${document}", the answers say otherwise`,
    kind,
    about,
    [answers, { agUnterlagen: [document] }],
    [answers, {}],
  );
/** A paper about an answer of the employer's own: ticked while it was true, the answer changed later. */
const paperKept = (document: string, about: RegExp, was: Answers, now: Answers) =>
  pf(
    `"${document}" ticked, the employer's answer changed afterwards`,
    'feste',
    about,
    [{}, { ...was, agUnterlagen: [document] }],
    [{}, now],
    { later: { arbeitgeber: now } },
  );

/** An Aushilfe earlier in the year, at work on so many days of its two weeks. */
const EARLIER = (days: string): Answers => ({
  vorbeschJahr: true,
  vorbeschaeftigungen: [
    {
      rowId: 'r1',
      vbArbeitgeber: 'Beispiel AG',
      vbArt: 'kurzfristig',
      vbVon: '2026-01-05',
      vbBis: '2026-01-18',
      vbArbeitstage: days,
      vbEntgeltMonat: '800.00',
    },
  ],
});

/** A child the digital retrieval of the authorities does not find. */
const CHILD_ABROAD: Answers = {
  kinder: true,
  kinderUnter25: '1',
  kinderSonderfaelle: ['ausland'],
  kinderNichtAbrufbar: [
    {
      rowId: 'r1',
      kindGeburtsdatum: '2015-05-04',
      kindVerhaeltnis: 'leiblich',
      kindVerstorben: false,
    },
  ],
};

const bavContract = (bavBeitrag: string, bavZuschuss: string) => [
  { rowId: 'r1', bavWeg: 'direktversicherung', bavBeitrag, bavZuschuss },
];
const VWL = {
  agVwl: true,
  agVwlInstitut: 'Musterbank',
  agVwlVertrag: '4711',
  agVwlSeit: '2026-03',
  agVwlIban: 'DE89370400440532013000',
};

export const PERSONALFRAGEBOGEN: Contradiction[] = [
  // Requests and waivers on paper (§ 6 Abs. 1b, § 5 Abs. 4 S. 2 SGB VI)
  pf('exemption wanted, no request', 'minijob', /Befreiungsantrag/, [
    { rvBefreiungWunsch: 'ja' },
    {},
  ]),
  pf('request received, exemption not wanted', 'minijob', /Befreiungsantrag/, [
    {},
    { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-03-01' },
  ]),
  pf('request received, person never asked', 'feste', /Befreiungsantrag/, [
    {},
    { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-03-01' },
  ]),
  pf('already exempt, but no other Minijob', 'minijob', /Befreiung/, [
    { rvBefreiungWunsch: 'schonBefreit' },
    {},
  ]),
  pf('waiver wanted, none signed', 'altersrente', /Verzicht/, [{ rvVerzicht: 'ja' }, {}]),
  pf('waiver signed, not wanted', 'altersrente', /Verzicht/, [
    { rvVerzicht: 'nein' },
    { agUnterlagen: ['rvVerzicht'], agRvVerzichtEingang: '2026-03-01' },
  ]),
  pf('waiver signed, nothing to waive', 'feste', /Verzicht/, [
    {},
    { agUnterlagen: ['rvVerzicht'], agRvVerzichtEingang: '2026-03-01' },
  ]),
  // Papers the employer holds against what the person says; each would change a key
  paper('rentenbescheid', 'feste', /„Rentenbescheid“/),
  paper('pensionsbescheid', 'feste', /„Pensionsbescheid“/),
  paper('versorgungswerkBefreiung', 'feste', /„Befreiungsbescheid der Rentenversicherung/),
  paper('kvBefreiungsbescheid', 'ueberJaegPrivat', /„Befreiungsbescheid der Krankenkasse“/),
  paper('immatrikulation', 'feste', /„Immatrikulationsbescheinigung/),
  paper('schulbescheinigung', 'feste', /„Schulbescheinigung“/),
  paper('kinderNachweise', 'feste', /„Nachweise für nicht abrufbare Kinder“/),
  paper('pkvBescheinigung', 'feste', /„Bescheinigung der privaten Krankenversicherung/),
  paper('kvNachweis', 'ueberJaegPrivat', /„Mitgliedsbescheinigung der Krankenkasse“/),
  paper('elternzeitZustimmung', 'feste', /„Zustimmung des Arbeitgebers in der Elternzeit“/),
  paper('aufenthaltstitel', 'feste', /„Aufenthaltstitel/),
  paper('a1', 'feste', /„A1-Bescheinigung/),
  paper('lstbVorarbeitgeber', 'aushilfe', /„Lohnsteuerbescheinigungen früherer Arbeitgeber/),
  paper('sozialkasse', 'feste', /„Unterlagen der Sozialkasse/),
  paper('praktikumOrdnung', 'praktikum', /Nachweis über ein vorgeschriebenes Praktikum liegt vor/),
  paperKept(
    'bav',
    /„Unterlagen zur betrieblichen Altersversorgung“/,
    { agBav: 'arbeitgeber' },
    { agBav: 'keine' },
  ),
  paperKept(
    'vwlVertrag',
    /„Vertrag über vermögenswirksame Leistungen“/,
    { agVwl: true },
    { agVwl: false },
  ),
  paperKept(
    'schwerbehindertenausweis',
    /„Schwerbehindertenausweis/,
    { agSchwerbehinderung: 'schwerbehindert', agGdb: '60' },
    { agSchwerbehinderung: 'nein' },
  ),
  // What the other jobs, the pay and the kind of employment say together
  pf('Minijob with 650 € a month', 'minijob', /übersteigt die Geringfügigkeitsgrenze/, [
    {},
    { agMonatsentgelt: '650.00' },
  ]),
  pf('job subject to insurance with 500 €', 'feste', /nicht über der Geringfügigkeitsgrenze/, [
    {},
    { agMonatsentgelt: '500.00' },
  ]),
  // The other way round: an answer that calls for a paper nobody has (MISSING_PAPER)
  pf(
    'no contract, nor a proof of its terms',
    'feste',
    /Kein Arbeitsvertrag oder Nachweis der Vertragsbedingungen angekreuzt/,
    [{}, {}],
    [{}, { agUnterlagen: ['arbeitsvertrag'] }],
  ),
  pf(
    'private insurance, its certificate still to come',
    'ueberJaegPrivat',
    /Die Bescheinigung der privaten Krankenversicherung folgt/,
    [{ pkvBescheinigung: 'folgt' }, {}],
    [{ pkvBescheinigung: 'liegtBei' }, { agUnterlagen: ['pkvBescheinigung'] }],
  ),
  pf(
    'exempt from the KV, no notice',
    'ueberJaegPrivat',
    /Bescheid der Krankenkasse anfordern/,
    [{ kvBefreiung: 'ja' }, {}],
    [{ kvBefreiung: 'ja' }, { agUnterlagen: ['kvBefreiungsbescheid'] }],
  ),
  pf('children the authorities cannot retrieve, no proof', 'feste', /nicht digital abrufbar/, [
    CHILD_ABROAD,
    {},
  ]),
  pf('insured in another state, no A1', 'feste', /ohne A1-Bescheinigung/, [
    {},
    {
      agAuslandSvBetrieb: true,
      agSvAusland: true,
      agSvAuslandStaat: 'Frankreich',
      agSvAuslandA1: false,
    },
  ]),
  pf('Versorgungswerk without an exemption', 'feste', /ohne Befreiung für diese Beschäftigung/, [
    { versorgungswerk: 'offen' },
    {},
  ]),
  // Status against the job
  pf('pupil in full time', 'feste', /Schul|Schüler/, [
    { geburtsdatum: '2008-05-17', status: 'schueler', schulart: 'allgemein' },
    { agArbeitszeitform: 'vollzeit', agWochenstunden: '40.00' },
  ]),
  pf('pupil in a training', 'ausbildung', /Schul|Schüler/, [
    { status: 'schueler', schulart: 'allgemein' },
    {},
  ]),
  pf(
    'school ends after the first day',
    'feste',
    /Schule endet laut Angabe erst nach dem Beginn/,
    [
      {
        geburtsdatum: '2007-05-17',
        status: 'schulende',
        schulendeDatum: '2026-07-31',
        planNachSchule: 'arbeit',
      },
      {},
    ],
    [
      {
        geburtsdatum: '2007-05-17',
        status: 'schulende',
        schulendeDatum: '2025-07-31',
        planNachSchule: 'arbeit',
      },
      {},
    ],
  ),
  pf('Werkstudent without studies', 'werkstudent', /Studium|Werkstudent/, [
    { status: 'arbeitnehmer' },
    {},
  ]),
  pf('prescribed during studies, without studies', 'pflichtpraktikum', /Studi/, [
    { status: 'arbeitnehmer' },
    {},
  ]),
  pf(
    'retired without a pension',
    'feste',
    /Rente|Ruhestand/i,
    [{ geburtsdatum: '1958-01-02', status: 'ruhestand' }, {}],
    [{ geburtsdatum: '1958-01-02' }, {}],
  ),
  rare(
    'a training that is no employment is possible; so the keys may be right',
    'in training elsewhere, no other job',
    'feste',
    [{ geburtsdatum: '2005-05-17', status: 'ausbildungAnderswo' }, {}],
  ),
  rare(
    'a civil servant on leave without pay may name no other job',
    'civil servant, no other job',
    'feste',
    [{ status: 'beamter', beamtBeihilfe: true, krankenversicherung: 'privat' }, {}],
  ),
  rare(
    'the job at rest is easily not taken for another job',
    'parental leave elsewhere, no other job',
    'feste',
    [{ elternzeitAnderswo: true, elternzeitBis: '2026-12-31', elternzeitZustimmung: 'ja' }, {}],
  ),
  pf(
    'unemployed next to a main job',
    'feste',
    /mit anderen Beschäftigungen zusammen/,
    [
      {
        status: 'arbeitslos',
        leistungArbeitslos: 'arbeitslosengeld',
        arbeitsuchendSeit: '2026-01-01',
        ...nextTo(),
      },
      {},
    ],
    [nextTo(), {}],
  ),
  pf('Arbeitslosengeld with 40 hours a week', 'feste', /Ab 15 Wochenstunden/, [
    {
      status: 'arbeitslos',
      leistungArbeitslos: 'arbeitslosengeld',
      arbeitsuchendSeit: '2026-01-01',
    },
    { agArbeitszeitform: 'vollzeit', agWochenstunden: '40.00' },
  ]),
  // Insurance
  pf('private insurance, employer names a voluntary member', 'ueberJaegPrivat', /Selbstzahler/, [
    {},
    { agFirmenzahler: 'firmenzahler' },
  ]),
  pf(
    'statutory insurance above the JAEG, employer says not voluntary',
    'ueberJaegPrivat',
    /freiwillig/i,
    [{ krankenversicherung: 'gesetzlich' }, {}],
  ),
  pf('private insurance far below the JAEG without a reason', 'feste', /privat/i, [
    { krankenversicherung: 'privat' },
    {},
  ]),
  pf('above the JAEG only by the employer', 'feste', /Jahresarbeitsentgeltgrenze/, [
    {},
    { agUeberJaeg: true, agFirmenzahler: 'firmenzahler' },
  ]),
  pf('above the JAEG only by the pay', 'feste', /Jahresarbeitsentgeltgrenze/, [
    {},
    { agMonatsentgelt: '7500.00' },
  ]),
  // Whoever has a Kinderfreibetrag (§ 32 Abs. 6 EStG) or Steuerklasse II (§ 24b EStG) has or had a
  // child, so "no children", and with it the surcharge of § 55 Abs. 3 SGB XI, cannot be right.
  pf('no children, but Kinderfreibeträge', 'feste', /Kinderfreibeträge oder Steuerklasse II/, [
    { kinderfreibetraege: '2', kinder: false },
    {},
  ]),
  pf('no children, but Steuerklasse II', 'feste', /Kinderfreibeträge oder Steuerklasse II/, [
    { steuerklasse: '2', kinder: false },
    {},
  ]),
  pf('Steuerklasse VI without any other employer', 'feste', /weder ein anderer Arbeitgeber/, [
    { dienstverhaeltnis: 'weiteres' },
    {},
  ]),
  // Dates that contradict the first day or a birth date (§§ 236, 236a SGB VI: nobody draws a full
  // old-age pension before 60)
  pf(
    'old-age pension at 29',
    'feste',
    /Altersrente vor dem 60\. Geburtstag/,
    [{ ...RETIRED, renteSeit: '2020-01-01' }, {}],
    [{ geburtsdatum: '1960-01-17', ...RETIRED, renteSeit: '2024-01-01' }, {}],
  ),
  pf('old-age pension from before the birth', 'altersrente', /liegt vor der Geburt/, [
    { renteSeit: '1950-01-01' },
    {},
  ]),
  pf(
    "survivor's pension from before the birth",
    'feste',
    /beginnt laut Angabe vor der Geburt/,
    [{ bezugRente: true, rentenart: 'hinterbliebene', renteSeit: '1980-01-01' }, {}],
    [{ bezugRente: true, rentenart: 'hinterbliebene', renteSeit: '2020-01-01' }, {}],
  ),
  pf(
    'Pension wegen Alters at 32',
    'feste',
    /Pension wegen Alters vor dem 60\. Geburtstag/,
    [{ bezugPension: true, pensionArt: 'alter', pensionSeit: '2022-08-01' }, {}],
    [
      {
        geburtsdatum: '1960-05-17',
        bezugPension: true,
        pensionArt: 'alter',
        pensionSeit: '2022-08-01',
      },
      {},
    ],
  ),
  pf('pension begins after the first day', 'altersrente', /Rente beginnt/, [
    { renteSeit: '2026-08-01' },
    {},
  ]),
  pf('Pension begins after the first day', 'feste', /Pension beginnt/, [
    {
      geburtsdatum: '1960-05-17',
      status: 'ruhestand',
      bezugPension: true,
      pensionArt: 'alter',
      pensionSeit: '2026-08-01',
    },
    {},
  ]),
  pf('studies end before the first day', 'werkstudent', /Studienabschluss/, [
    { studienendeErwartet: '2026-01' },
    {},
  ]),
  pf(
    'parental leave ends before the first day',
    'feste',
    /Elternzeit/,
    [{ elternzeitAnderswo: true, elternzeitBis: '2025-12-31', ...nextTo() }, {}],
    [nextTo(), {}],
  ),
  pf('service ends before the first day', 'feste', /Wehrdienst/, [
    { status: 'dienst', dienstBis: '2025-12-31' },
    {},
  ]),
  pf('pension for incapacity ends before the first day', 'feste', /Erwerbsminderung/, [
    {
      bezugRente: true,
      rentenart: 'emVoll',
      renteSeit: '2020-01-01',
      emBefristetBis: '2025-12-31',
    },
    {},
  ]),
  pf(
    'unemployed only after the first day',
    'feste',
    /erst nach dem Beginn der Beschäftigung arbeitslos/,
    [{ status: 'arbeitslos', leistungArbeitslos: 'keine', arbeitsuchendSeit: '2026-08-01' }, {}],
    [{ status: 'arbeitslos', leistungArbeitslos: 'keine', arbeitsuchendSeit: '2026-01-01' }, {}],
  ),
  pf(
    'proof of the disability ended before the first day',
    'feste',
    /vor dem ersten Tag abgelaufen/,
    [
      {},
      {
        agSchwerbehinderung: 'schwerbehindert',
        agGdb: '60',
        agSbGueltigAb: '2020-01-01',
        agSbGueltigBis: '2025-12-31',
      },
    ],
    [{}, { agSchwerbehinderung: 'schwerbehindert', agGdb: '60', agSbGueltigAb: '2020-01-01' }],
  ),
  // Two answers of the employer
  // Audit 2026-12-26: a share above its whole amount, and more hours than the stated days have.
  pf(
    'bAV subsidy above the whole contribution',
    'feste',
    /Zuschuss des Arbeitgebers ist höher/,
    [{}, { agBav: 'beides', agBavVertraege: bavContract('100.00', '200.00') }],
    [{}, { agBav: 'beides', agBavVertraege: bavContract('300.00', '200.00') }],
  ),
  pf(
    "employer's share of the VL above the whole savings rate",
    'feste',
    /Anteil des Arbeitgebers ist höher/,
    [{}, { ...VWL, agVwlArbeitgeber: '40.00', agVwlSparrate: '26.00' }],
    [{}, { ...VWL, agVwlArbeitgeber: '26.00', agVwlSparrate: '40.00' }],
  ),
  pf(
    '40 hours a week on one day',
    'feste',
    /Stunden passen nicht in die angegebenen Arbeitstage/,
    [{}, { agArbeitszeitform: 'vollzeit', agWochenstunden: '40.00', agArbeitstageProWoche: '1.0' }],
    [{}, { agArbeitszeitform: 'vollzeit', agWochenstunden: '40.00', agArbeitstageProWoche: '5.0' }],
  ),
  pf('severely disabled with a degree of 30', 'feste', /Grad der Behinderung/, [
    {},
    { agSchwerbehinderung: 'schwerbehindert', agGdb: '30' },
  ]),
  pf('gleichgestellt with a degree of 60', 'feste', /Grad der Behinderung/, [
    {},
    { agSchwerbehinderung: 'gleichgestellt', agGdb: '60' },
  ]),
  pf('full time with 10 hours a week', 'feste', /Vollzeit mit weniger als 35/, [
    {},
    { agArbeitszeitform: 'vollzeit', agWochenstunden: '10.00' },
  ]),
  pf('part time with 40 hours a week', 'feste', /Teilzeit mit 40 oder mehr/, [
    {},
    { agArbeitszeitform: 'teilzeit', agWochenstunden: '40.00' },
  ]),
  pf('Minijob with 40 hours a week', 'minijob', /Wochenstunden/, [
    {},
    { agWochenstunden: '40.00' },
  ]),
  pf('Aushilfe whose contract runs on', 'aushilfe', /befristet/, [
    {},
    { agBefristetBis: '2026-10-15' },
  ]),
  pf('Aushilfe without a fixed term', 'aushilfe', /Nicht im Voraus befristet: keine kurzfristige/, [
    {},
    { agBefristet: false },
  ]),
  pf('Aushilfe with more working days than days', 'aushilfe', /mehr Arbeitstage angegeben/, [
    {},
    { agKurzfristigArbeitstage: '200' },
  ]),
  pf('internship whose contract runs on', 'praktikum', /befristet/, [
    {},
    { agBefristet: true, agBefristetBis: '2027-12-31' },
  ]),
  pf('training whose contract ends two years before it', 'ausbildung', /kürzer befristet/, [
    {},
    { agBefristet: true, agBefristetBis: '2027-02-28' },
  ]),
  pf('training whose contract runs on after it', 'ausbildung', /länger befristet/, [
    {},
    { agBefristet: true, agBefristetBis: '2030-02-28' },
  ]),
  pf(
    'earlier job with more working days than days',
    'aushilfe',
    /früheren Beschäftigung dieses Jahres sind mehr Arbeitstage/,
    [EARLIER('60'), {}],
    [EARLIER('10'), {}],
  ),
  pf('Ausbildungsvergütung without a training', 'feste', /Ausbildungsvergütung/, [
    {},
    {
      agEntgeltArt: 'ausbildungsverguetung',
      agAusbildungsverguetung: [{ rowId: 'r1', avJahr: '1', avBetrag: '1000.00' }],
    },
  ]),
  pf('birth date against the insurance number', 'feste', /Versicherungsnummer/, [
    { versicherungsnummer: '65170591M521' },
    {},
  ]),
  pf(
    'Regelaltersgrenze denied, but reached by the birth date',
    'feste',
    /Regelaltersgrenze/,
    [
      { geburtsdatum: '1960-01-17', ragErreicht: 'nein' },
      { agBeschaeftigungsbeginn: '2026-08-01' },
    ],
    [{ geburtsdatum: '1960-01-17', ragErreicht: 'ja' }, { agBeschaeftigungsbeginn: '2026-08-01' }],
  ),
  // A contradiction with the other jobs
  rare(
    'the hint minijobNebenAnderen asks to compare the other Minijobs, without naming the exemption',
    'exempt in the other Minijob, not here',
    'minijob',
    [
      {
        rvBefreiungWunsch: 'nein',
        ...nextTo({
          jobArt: 'minijob',
          jobEntgeltMonat: '100.00',
          jobStundenWoche: '2.00',
          jobRvBefreit: 'ja',
        }),
      },
      {},
    ],
  ),
  pf('says exempt elsewhere, the other Minijob is not', 'minijob', /Befreiung/, [
    {
      rvBefreiungWunsch: 'schonBefreit',
      ...nextTo({
        jobArt: 'minijob',
        jobEntgeltMonat: '100.00',
        jobStundenWoche: '2.00',
        jobRvBefreit: 'nein',
      }),
    },
    {},
  ]),
  pf(
    'Aktivrente in Steuerklasse VI without the confirmation',
    'altersrente',
    /bestätigt nicht, dass die Aktivrente/,
    [{ dienstverhaeltnis: 'weiteres', aktivrenteNichtAnderswo: false }, {}],
    [{ dienstverhaeltnis: 'weiteres', aktivrenteNichtAnderswo: true }, {}],
  ),
];

const change = (cast: Cast, role: string, answers: Answers): Cast => ({
  ...cast,
  [role]: { ...cast[role], ...answers },
});
const other =
  (cast: Cast, role: string) =>
  (name: string, about: RegExp, wrong: Answers, right: Answers = {}): Contradiction => ({
    name,
    wrong: change(cast, role, wrong),
    right: change(cast, role, right),
    about,
  });
const report = (role: string, ...rest: Parameters<ReturnType<typeof other>>) =>
  other(SOFORTMELDUNG, role)(...rest);
const mandate = other(SEPA_MANDAT, 'kontoinhaber');
const consent = other(STEUERFREIGABE, 'mandant');
const car = other(DIENSTWAGEN, 'arbeitgeber');
const leaving = other({ arbeitgeber: AUSTRITT }, 'arbeitgeber');
const voucher = other({ aussteller: EIGENBELEG }, 'aussteller');

export const OTHER_FORMS: Readonly<Record<string, Contradiction[]>> = {
  dienstwagen: [
    ...[
      'fahrtenbuch',
      'einzelbewertung',
      'zuzahlung',
      'heimfahrten',
      'fahrer',
      'mehrereNutzer',
      'ladestrom',
      'gehaltsumwandlung',
    ].map((option) => car(`special case ${option}`, /Sonderfall/, { agSonderfaelle: [option] })),
    // § 6 Abs. 1 Nr. 4 S. 3, § 8 Abs. 2 S. 4 EStG: the Fahrtenbuch replaces the 1 %
    car('Fahrtenbuch against the proposed rate', /Ansatz.*Fahrtenbuch|Fahrtenbuch.*prüfen/i, {
      agSonderfaelle: ['fahrtenbuch'],
    }),
    car('no erste Tätigkeitsstätte, but drives to it', /erste Tätigkeitsstätte/, {
      agErsteTaetigkeitsstaette: 'keine',
    }),
    car('handed over before it was registered', /Erstzulassung|zugelassen/, {
      agErstzulassung: '2026-05-02',
    }),
    car(
      'first private use by anyone after this hand-over',
      /Überlass|überlass/,
      { agAntrieb: 'elektro', agAnschaffung: '2024-05-02', agErstUeberlassungPrivat: '2026-09-01' },
      { agAntrieb: 'elektro', agAnschaffung: '2024-05-02', agErstUeberlassungPrivat: '2026-03-01' },
    ),
    {
      ...car('drives allowed, no distance', /Entfernung/, {}),
      wrong: change(DIENSTWAGEN, 'person', { entfernungKm: undefined }),
    },
  ],
  austritt: [
    leaving('letter dated after its receipt', /datiert|Zugang/, {
      agKuendigungDatum: '2026-04-20',
    }),
    leaving('received after the end', /zugegangen|Zugang/, {
      agKuendigungDatum: '2026-07-01',
      agKuendigungZugang: '2026-07-02',
    }),
    leaving('fristlos, but ends three months later', /Eine fristlose Kündigung beendet es/, {
      agKuendigungArt: 'fristlos',
    }),
    leaving('Abfindung by § 1a KSchG, never offered', /ein solches Angebot aber nicht/, {
      agAbfindungsangebot1a: false,
    }),
    leaving('in the firm since after the end', /Betrieb seit|Betriebszugehörigkeit/, {
      agBetriebszugehoerigkeitSeit: '2026-08-01',
    }),
    leaving(
      'pay beyond the end, until before it',
      /Arbeitsentgelt/,
      { agEntgeltUeberEnde: 'ja', agEntgeltUeberEndeBis: '2026-05-31' },
      { agEntgeltUeberEnde: 'ja', agEntgeltUeberEndeBis: '2026-07-31' },
    ),
    leaving(
      'released from work after the end',
      /Freistellung/,
      { agFreistellung: 'unwiderruflichEinseitig', agFreistellungAb: '2026-08-01' },
      { agFreistellung: 'unwiderruflichEinseitig', agFreistellungAb: '2026-06-01' },
    ),
  ],
  eigenbeleg: [
    voucher('issued before it happened', /Datum/, { ausstellungsdatum: '2026-02-01' }),
    voucher(
      'a company cannot draw privately',
      /Kapitalgesellschaft/,
      { vorgangsart: 'privatentnahme', rechtsform: 'kapitalgesellschaft' },
      { vorgangsart: 'privatentnahme', rechtsform: 'einzelunternehmen' },
    ),
    voucher('paid in cash, not in the cash book', /Kassenbuch/, { kassenbuch: false }),
    voucher(
      'a gift above the limit',
      /Freigrenze/,
      { artAusgabe: 'geschenk', betrag: '80.00' },
      {},
    ),
  ],
  sofortmeldung: [
    report('person', 'birth date against the insurance number', /Versicherungsnummer/, {
      versicherungsnummer: '65170591M521',
    }),
    report(
      'person',
      'foreign postcode against the state',
      /Postleitzahl/,
      {
        anschriftAusland: true,
        anschriftStaat: 'Frankreich',
        postleitzahlAusland: '1234',
      },
      {
        anschriftAusland: true,
        anschriftStaat: 'Frankreich',
        postleitzahlAusland: '75001',
      },
    ),
    report('arbeitgeber', 'another family name to the employer', /Familienname/, {
      agFamilienname: 'Beispiel',
    }),
    report('arbeitgeber', 'other first names to the employer', /Vorname/, { agVorname: 'Klara' }),
  ],
  lohnmeldung: [
    {
      name: 'absence outside the month of the report',
      wrong: LOHNMELDUNG('2026-11', '2026-12-03:urlaub'),
      right: LOHNMELDUNG('2026-11', '2026-11-03:urlaub'),
      about: /03\.12\.2026/,
    },
  ],
  'sepa-mandat': [
    mandate(
      'BIC of another state than the IBAN',
      /BIC/,
      { iban: 'AT611904300234573201', bic: 'BNPAFRPP' },
      { iban: 'AT611904300234573201', bic: 'BKAUATWW' },
    ),
    mandate('direct debit from an account outside SEPA', /SEPA-Raum/, {
      iban: 'TR330006100519786457841326',
      bic: 'TGBATRIS',
    }),
  ],
  steuerfreigabe: [
    consent('the client restricts the consent', /Einschränkung/, {
      einschraenkungenMandant: 'nur die Einkommensteuer',
    }),
  ],
};
