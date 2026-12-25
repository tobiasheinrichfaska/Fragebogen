// Personalfragebogen 1.4.0: Berufsmäßigkeit, earlier times, jobs at rest, RV in the Minijob, the
// Versorgungswerk and the ninth digit of the Tätigkeitsschlüssel (audit of December 2026). Each case
// names what 1.3.0 (published, frozen) proposes and what 1.4.0 must propose; the reasons stand in
// docs/rechtliches.md § 12. "(p)" = "bitte prüfen". Fictitious persons. Not legal advice.
import { HINT_TESTS } from '../../src/logic/hints';
import { fieldsById, visibleFields } from '../../src/logic/form';
import { ANLAGE_16 } from '../support/anlage16';
import { assess, shownValue, type Answers } from '../support/svCase';
import {
  before,
  employer,
  exclusions,
  form,
  full,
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

type Row = [string, Answers, Answers, string, string];

/** An internship nobody prescribes, 01.06. to 31.08.2026, 1.500 € a month. */
const drei = (more: Answers = {}) =>
  praktikum({
    agBeschaeftigungsbeginn: '2026-06-01',
    agPraktikumArt: 'orientierung',
    agPraktikumBis: '2026-08-31',
    agMonatsentgelt: '1500.00',
    agVorlesungszeitStunden: null,
    agNurSemesterferien: null,
    ...more,
  });
/** A helper, 01.07. to 31.08.2026, 43 working days, 2.500 € a month. */
const sommer = (more: Answers = {}) =>
  shortTerm({
    agBeschaeftigungsbeginn: '2026-07-01',
    agKurzfristigBis: '2026-08-31',
    agBefristetBis: '2026-08-31',
    agKurzfristigArbeitstage: '43',
    agMonatsentgelt: '2500.00',
    ...more,
  });
const praktikant = (more: Answers = {}) => person({ artLautVereinbarung: 'praktikum', ...more });
const aushilfe = (more: Answers = {}) =>
  person({ artLautVereinbarung: 'aushilfe', vorbeschJahr: false, ...more });
const schulende = (planNachSchule: string): Answers => ({
  geburtsdatum: '2007-05-17',
  status: 'schulende',
  planNachSchule,
});
const arbeitslos = { status: 'arbeitslos', leistungArbeitslos: 'keine' };
/** No other status fits: the description is free text, which no rule reads. */
const absolvent = {
  geburtsdatum: '2001-05-17',
  status: 'sonstiges',
  situationSonstiges: 'Studium abgeschlossen, suche meine erste Stelle',
};
const job = (n: number, jobArt: string, betrag: string, more: Answers = {}) => ({
  rowId: `r${String(n)}`,
  jobArbeitgeber: `Betrieb ${String(n)}`,
  jobArt,
  jobSeit: '2025-01-01',
  jobEntgeltMonat: betrag,
  ...more,
});
const daneben = (...weitereJobs: unknown[]): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs,
});
const frueher = (von: string, bis: string, tage: string, more: Answers = {}): Answers => ({
  vorbeschJahr: true,
  vorbeschaeftigungen: [
    {
      rowId: 'r1',
      vbArbeitgeber: 'Betrieb',
      vbVon: von,
      vbBis: bis,
      vbArt: 'kurzfristig',
      vbArbeitstage: tage,
      vbEntgeltMonat: '1500.00',
    },
  ],
  ...more,
});
/** GfR 2026 example 3b: hired again in December. */
const dezember = (more: Answers = {}) =>
  shortTerm({
    agBeschaeftigungsbeginn: '2026-12-15',
    agKurzfristigBis: '2026-12-23',
    agBefristetBis: '2026-12-23',
    agKurzfristigArbeitstage: '7',
    agMonatsentgelt: '1500.00',
    agFrueherBeschaeftigt: true,
    agErsteintritt: '2026-06-01',
    ...more,
  });
/** An extension entered as a change: 01.06. to 31.07.2026, first entry on 01.04.2026. */
const verlaengerung = (more: Answers = {}) =>
  shortTerm({
    agAnlass: 'aenderung',
    agBeschaeftigungsbeginn: '2026-06-01',
    agErsteintritt: '2026-04-01',
    agKurzfristigArbeitstage: '44',
    agMonatsentgelt: '1500.00',
    ...more,
  });
const elternzeit = { elternzeitAnderswo: true };
const wunsch = (rvBefreiungWunsch: string): Answers => ({
  artLautVereinbarung: 'unbekannt',
  vorbeschJahr: false,
  rvBefreiungWunsch,
});
const eingang: Answers = { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-03-10' };
const versorgt = (geburtsdatum: string, rvVerzicht = 'nein'): Answers => ({
  geburtsdatum,
  status: 'ruhestand',
  bezugRente: true,
  rentenart: 'versorgungswerkAlter',
  versorgungswerk: 'befreit',
  rvVerzicht,
});
const pensionaer = (more: Answers = {}): Answers => ({
  geburtsdatum: '1963-05-17',
  status: 'ruhestand',
  bezugPension: true,
  pensionArt: 'alter',
  beamtBeihilfe: true,
  krankenversicherung: 'privat',
  versorgungswerk: 'befreit',
  rvVerzicht: 'nein',
  ...more,
});

const CASES: Record<string, Row[]> = {
  'nicht vorgeschriebenes Praktikum bis drei Monate: nicht kurzfristig, wenn berufsmäßig': [
    ['arbeitslos gemeldet', praktikant(arbeitslos), drei(), '110 · 0000', '101 (p) · 1111'],
    ['in Elternzeit', praktikant(elternzeit), drei(), '110 · 0000', '101 (p) · 1111'],
    [
      'zwischen Schule und Ausbildung',
      praktikant(schulende('ausbildung')),
      drei(),
      '110 · 0000',
      '101 (p) · 1111',
    ],
    [
      'zwischen Schule und Arbeit',
      praktikant(schulende('arbeit')),
      drei(),
      '110 · 0000',
      '101 (p) · 1111',
    ],
    [
      'zwischen Schule und Studium',
      praktikant(schulende('studium')),
      drei(),
      '110 · 0000',
      '110 · 0000',
    ],
    [
      'nach der Schule, Vorhaben offen',
      praktikant(schulende('offen')),
      drei(),
      '110 · 0000',
      '110 (p) · 0000 (p)',
    ],
    [
      'Status „etwas anderes“: Berufsmäßigkeit offen',
      praktikant(absolvent),
      drei(),
      '110 · 0000',
      '110 (p) · 0000 (p)',
    ],
    [
      'arbeitslos gemeldet, 500 €: Berufsmäßigkeit ohne Bedeutung',
      praktikant(arbeitslos),
      drei({ agMonatsentgelt: '500.00' }),
      '110 · 0000',
      '110 · 0000',
    ],
    [
      'freiwilliges Praktikum im Urlaubssemester',
      student({ urlaubssemester: true, artLautVereinbarung: 'praktikum' }),
      drei({ agPraktikumArt: 'freiwillig', agVorlesungszeitStunden: '38.00', agRandzeiten: false }),
      '110 · 0000',
      '101 (p) · 1111 (p)',
    ],
    [
      'Werkstudent im Urlaubssemester, zwei Monate',
      student({ urlaubssemester: true, artLautVereinbarung: 'werkstudent' }),
      werkstudent({ agBefristet: true, agBefristetBis: '2026-04-30' }),
      '110 · 0000',
      '101 (p) · 3111 (p)',
    ],
    [
      'Werkstudent, zwei Monate',
      student({ artLautVereinbarung: 'werkstudent' }),
      werkstudent({ agBefristet: true, agBefristetBis: '2026-04-30' }),
      '110 · 0000',
      '110 · 0000',
    ],
  ],
  'kurzfristige Aushilfe: Arbeit nach der Schule, Urlaubssemester, ruhende Beschäftigung': [
    [
      'Schule beendet, dann Arbeit',
      aushilfe(schulende('arbeit')),
      sommer(),
      '110 · 0000',
      '101 (p) · 3111 (p)',
    ],
    [
      'Schule beendet, noch offen',
      aushilfe(schulende('offen')),
      sommer(),
      '110 · 0000',
      '110 (p) · 0000 (p)',
    ],
    [
      'Schule beendet, noch offen, 500 €',
      aushilfe(schulende('offen')),
      sommer({ agMonatsentgelt: '500.00' }),
      '110 · 0000',
      '110 · 0000',
    ],
    ['Status „etwas anderes“', aushilfe(absolvent), sommer(), '110 · 0000', '110 (p) · 0000 (p)'],
    [
      'Status „etwas anderes“, 500 €',
      aushilfe(absolvent),
      sommer({ agMonatsentgelt: '500.00' }),
      '110 · 0000',
      '110 · 0000',
    ],
    [
      'Status „etwas anderes“ mit Grundsicherungsgeld',
      aushilfe({ ...absolvent, grundsicherung: true, leistungArbeitslos: 'grundsicherungsgeld' }),
      sommer(),
      '101 (p) · 3111 (p)',
      '101 (p) · 3111 (p)',
    ],
    [
      'Schule beendet, dann Studium',
      aushilfe(schulende('studium')),
      sommer(),
      '110 · 0000',
      '110 · 0000',
    ],
    [
      'Schule beendet, dann Arbeit, vier Monate',
      aushilfe(schulende('arbeit')),
      sommer({
        agKurzfristigBis: '2026-10-31',
        agBefristetBis: '2026-10-31',
        agKurzfristigArbeitstage: '87',
      }),
      '101 (p) · 1111',
      '101 (p) · 1111',
    ],
    [
      'Urlaubssemester',
      student({ urlaubssemester: true, artLautVereinbarung: 'aushilfe' }),
      sommer(),
      '110 · 0000',
      '101 (p) · 3111 (p)',
    ],
    [
      'Studium ohne Beurlaubung',
      student({ artLautVereinbarung: 'aushilfe', vorbeschJahr: false }),
      sommer(),
      '110 · 0000',
      '110 · 0000',
    ],
    [
      'unbezahlter Urlaub in der Hauptbeschäftigung',
      aushilfe({
        ruhendeBeschaeftigung: 'unbezahlterUrlaub',
        ...daneben(job(1, 'svpflichtig', '0.00')),
      }),
      sommer(),
      '110 · 0000',
      '101 (p) · 3111 (p)',
    ],
    [
      'Elternzeit bei demselben Arbeitgeber',
      aushilfe({ ruhendeBeschaeftigung: 'elternzeitHier' }),
      sommer(),
      '110 · 0000',
      '101 (p) · 3111 (p)',
    ],
    [
      'Hauptbeschäftigung läuft',
      aushilfe({ ruhendeBeschaeftigung: 'nein', ...daneben(job(1, 'svpflichtig', '3000.00')) }),
      sommer(),
      '110 · 0000',
      '110 · 0000',
    ],
  ],
  'Zeitgrenze: frühere Zeiten, auch bei diesem Arbeitgeber': [
    [
      'Praktikum nach einer Aushilfe im selben Jahr',
      student({
        artLautVereinbarung: 'praktikum',
        ...frueher('2026-02-01', '2026-04-30', '60'),
      }),
      drei({
        agBeschaeftigungsbeginn: '2026-07-01',
        agPraktikumArt: 'freiwillig',
        agPraktikumBis: '2026-09-30',
        agArbeitstageProWoche: '5.0',
        agVorlesungszeitStunden: '40.00',
        agRandzeiten: false,
      }),
      '110 · 0000',
      '101 · 1111',
    ],
    [
      'wieder eingestellt, frühere Zeit nicht eingetragen',
      aushilfe({ vorbeschJahr: false }),
      dezember(),
      '110 · 0000',
      '110 (p) · 0000 (p)',
    ],
    [
      'wieder eingestellt, frühere Zeit eingetragen',
      aushilfe(frueher('2026-06-01', '2026-09-13', '70')),
      dezember(),
      '101 (p) · 3111 (p)',
      '101 (p) · 3111 (p)',
    ],
    [
      'wieder eingestellt für 600 € (GfR Beispiel 3b)',
      aushilfe(frueher('2026-06-01', '2026-09-13', '70')),
      dezember({ agMonatsentgelt: '600.00' }),
      '109 (p) · 6100',
      '109 (p) · 6100',
    ],
    [
      'zuletzt vor zwei Jahren hier beschäftigt',
      aushilfe({ vorbeschJahr: false, status: 'haushalt' }),
      dezember({ agErsteintritt: '2024-06-01' }),
      '110 · 0000',
      '110 · 0000',
    ],
    [
      'Beginn im Februar 2027, frühere Aushilfe über den Jahreswechsel',
      aushilfe(frueher('2026-12-01', '2027-01-31', '42')),
      shortTerm({
        agBeschaeftigungsbeginn: '2027-02-01',
        agKurzfristigBis: '2027-04-30',
        agBefristetBis: '2027-04-30',
        agKurzfristigArbeitstage: '62',
        agMonatsentgelt: '1500.00',
      }),
      '101 (p) · 1111',
      '101 (p) · 1111',
    ],
    [
      'Verlängerung, frühere Zeit nicht eingetragen',
      aushilfe({ vorbeschJahr: false }),
      verlaengerung(),
      '110 · 0000',
      '110 (p) · 0000 (p)',
    ],
    [
      'Verlängerung, frühere Zeit eingetragen',
      aushilfe(frueher('2026-04-01', '2026-05-31', '42')),
      verlaengerung(),
      '101 (p) · 3111 (p)',
      // Since the first entry on 01.04.2026 it lasts more than ten weeks.
      '101 (p) · 1111',
    ],
    [
      'Verlängerung über den Jahreswechsel, nicht eingetragen',
      aushilfe({ vorbeschJahr: false }),
      verlaengerung({ agErsteintritt: '2025-11-01' }),
      '110 · 0000',
      '110 (p) · 0000 (p)',
    ],
  ],
  'Minijobs in der Elternzeit: Die ruhende Hauptbeschäftigung zählt nicht (GfR B 2.2.2.4)': [
    [
      '300 € und 200 €, Hauptbeschäftigung mit 0 € eingetragen',
      person({
        ...elternzeit,
        ...daneben(job(1, 'svpflichtig', '0.00'), job(2, 'minijob', '300.00')),
      }),
      minijob({ agMonatsentgelt: '200.00' }),
      '101 (p) · 1101 (p)',
      '109 (p) · 6100 (p)',
    ],
    [
      '300 € und 200 €, Hauptbeschäftigung mit 3.000 € eingetragen',
      person({
        ...elternzeit,
        ...daneben(job(1, 'svpflichtig', '3000.00'), job(2, 'minijob', '300.00')),
      }),
      minijob({ agMonatsentgelt: '200.00' }),
      '101 (p) · 1101 (p)',
      '109 (p) · 6100 (p)',
    ],
    [
      '300 € und 400 €: zusammen über der Grenze',
      person({
        ...elternzeit,
        ...daneben(job(1, 'svpflichtig', '0.00'), job(2, 'minijob', '300.00')),
      }),
      minijob({ agMonatsentgelt: '400.00' }),
      '101 (p) · 1101 (p)',
      '101 (p) · 1111 (p)',
    ],
    [
      'ohne Elternzeit, unverändert',
      person(daneben(job(1, 'svpflichtig', '3000.00'), job(2, 'minijob', '300.00'))),
      minijob({ agMonatsentgelt: '200.00' }),
      '101 (p) · 1101 (p)',
      '101 (p) · 1101 (p)',
    ],
  ],
  'Rentenversicherung im Minijob, gleich wie er bezeichnet ist': [
    [
      'Altersvollrente nach der Regelaltersgrenze, freiwilliges Praktikum',
      person({ ...full, geburtsdatum: '1958-05-17', rvVerzicht: 'nein' }),
      praktikum({ agMonatsentgelt: '500.00' }),
      '109 · 6300',
      '109 · 6500',
    ],
    [
      'Altersvollrente mit Verzicht, freiwilliges Praktikum',
      person({ ...full, geburtsdatum: '1958-05-17', rvVerzicht: 'ja' }),
      praktikum({ agMonatsentgelt: '500.00' }),
      '109 · 6100',
      '109 · 6100',
    ],
    [
      'Werkstudent mit Befreiungsantrag',
      student(wunsch('ja')),
      werkstudent({ agMonatsentgelt: '500.00', ...eingang }),
      '109 · 6100',
      '109 · 6500',
    ],
    [
      'gescheiterte Aushilfe mit Befreiungsantrag',
      person(wunsch('ja')),
      shortTerm({
        agMonatsentgelt: '500.00',
        agKurzfristigBis: '2026-08-31',
        agBefristetBis: '2026-08-31',
        agKurzfristigArbeitstage: '120',
        ...eingang,
      }),
      '109 (p) · 6100',
      '109 (p) · 6500',
    ],
    [
      'Zwischenpraktikum im Studium mit Befreiungsantrag: kein Pauschalbeitrag',
      student(wunsch('ja')),
      praktikum({ agMonatsentgelt: '500.00', ...eingang }),
      '109 · 6100',
      '109 · 6000',
    ],
    [
      'Zwischenpraktikum im Studium ohne Befreiung',
      student(wunsch('nein')),
      praktikum({ agMonatsentgelt: '500.00' }),
      '109 · 6100',
      '109 · 6100',
    ],
    [
      'Praktikum nach dem Studium mit Befreiungsantrag',
      person(wunsch('ja')),
      praktikum({ agMonatsentgelt: '500.00', ...eingang }),
      '109 · 6100',
      '109 · 6500',
    ],
    [
      'im anderen Minijob befreit, hier „nein“',
      person({
        artLautVereinbarung: 'minijob',
        rvBefreiungWunsch: 'nein',
        ...daneben(job(1, 'minijob', '100.00', { jobRvBefreit: 'ja' })),
      }),
      minijob(),
      '109 (p) · 6100 (p)',
      '109 · 6500',
    ],
    [
      'im anderen Minijob nicht befreit',
      person({
        artLautVereinbarung: 'minijob',
        rvBefreiungWunsch: 'nein',
        ...daneben(job(1, 'minijob', '100.00', { jobRvBefreit: 'nein' })),
      }),
      minijob(),
      '109 (p) · 6100 (p)',
      '109 · 6100',
    ],
    [
      '„schon befreit“ ohne anderen Minijob',
      person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'schonBefreit' }),
      minijob(),
      '109 · 6500',
      '109 · 6100 (p)',
    ],
    [
      '„schon befreit“ mit anderem Minijob',
      person({
        artLautVereinbarung: 'minijob',
        rvBefreiungWunsch: 'schonBefreit',
        ...daneben(job(1, 'minijob', '100.00', { jobRvBefreit: 'ja' })),
      }),
      minijob(),
      '109 (p) · 6500 (p)',
      '109 · 6500',
    ],
  ],
  'Arbeitslosenversicherung: der Minijob bleibt frei (§ 27 Abs. 2 SGB III)': [
    [
      'Werkstudent neben einem Werkstudentenjob',
      student(daneben(job(1, 'svpflichtig', '1000.00', { jobStundenWoche: '15' }))),
      werkstudent({ agMonatsentgelt: '500.00', agVorlesungszeitStunden: '10.00' }),
      '109 · 6110',
      '109 · 6100',
    ],
    [
      'Werkstudent im 26. Fachsemester, privat versichert und befreit',
      student({
        fachsemester: '26',
        krankenversicherung: 'privat',
        versorgungswerk: 'befreit',
      }),
      werkstudent({ agMonatsentgelt: '500.00' }),
      '190 · 0010',
      '190 · 0000',
    ],
    [
      'Praktikum als weiterer Minijob neben der Hauptbeschäftigung',
      person(daneben(job(1, 'svpflichtig', '3000.00'), job(2, 'minijob', '300.00'))),
      praktikum({ agMonatsentgelt: '300.00' }),
      '101 · 1111',
      '101 · 1101 (p)',
    ],
    [
      'Werkstudent als weiterer Minijob neben der Hauptbeschäftigung',
      student({
        fachsemester: '26',
        ...daneben(job(1, 'svpflichtig', '3000.00'), job(2, 'minijob', '300.00')),
      }),
      werkstudent({ agMonatsentgelt: '300.00' }),
      '101 (p) · 1111',
      '101 (p) · 1101 (p)',
    ],
  ],
  'Versorgungswerk: beantragt ist nicht erteilt': [
    [
      'beantragt',
      person({ versorgungswerk: 'beantragt' }),
      employer({ agMonatsentgelt: '5000.00' }),
      '101 · 1011',
      '101 · 1111 (p)',
    ],
    [
      'erteilt',
      person({ versorgungswerk: 'befreit' }),
      employer({ agMonatsentgelt: '5000.00' }),
      '101 · 1011',
      '101 · 1011',
    ],
    [
      'noch nicht beantragt',
      person({ versorgungswerk: 'offen' }),
      employer({ agMonatsentgelt: '5000.00' }),
      '101 · 1111 (p)',
      '101 · 1111 (p)',
    ],
    [
      'beantragt, Minijob, privat versichert',
      person({ versorgungswerk: 'beantragt', krankenversicherung: 'privat' }),
      minijob(),
      '190 · 0000',
      '109 · 0100 (p)',
    ],
    [
      'erteilt, Minijob, privat versichert',
      person({ versorgungswerk: 'befreit', krankenversicherung: 'privat' }),
      minijob(),
      '190 · 0000',
      '190 · 0000',
    ],
  ],
  'Altersrente oder Pension neben der Befreiung für das Versorgungswerk': [
    [
      'Altersrente des Versorgungswerks nach der Regelaltersgrenze',
      person(versorgt('1958-05-17')),
      employer({ agMonatsentgelt: '3000.00' }),
      '119 · 3021 (p)',
      '119 · 3321',
    ],
    [
      'dieselbe mit Verzicht',
      person(versorgt('1958-05-17', 'ja')),
      employer({ agMonatsentgelt: '3000.00' }),
      '120 · 3021 (p)',
      '120 (p) · 3121 (p)',
    ],
    ['dieselbe im Minijob', person(versorgt('1958-05-17')), minijob(), '109 · 6000', '109 · 6500'],
    [
      'Altersrente des Versorgungswerks vor der Regelaltersgrenze',
      person(versorgt('1963-05-17')),
      employer({ agMonatsentgelt: '3000.00' }),
      '119 · 3011',
      '101 (p) · 3011 (p)',
    ],
    [
      'dieselbe mit Verzicht',
      person(versorgt('1963-05-17', 'ja')),
      employer({ agMonatsentgelt: '3000.00' }),
      '120 · 3011',
      '120 (p) · 3111 (p)',
    ],
    [
      'Pension wegen Alters',
      person(pensionaer()),
      employer({ agMonatsentgelt: '3000.00' }),
      '119 · 0010',
      '119 · 0310',
    ],
    ['Pension wegen Alters, Minijob', person(pensionaer()), minijob(), '190 · 0000', '109 · 0500'],
    [
      'gesetzliche Vollrente vor der Regelaltersgrenze',
      person({
        ...full,
        geburtsdatum: '1962-05-01',
        renteSeit: '2025-06-01',
        versorgungswerk: 'befreit',
      }),
      employer({ agMonatsentgelt: '5000.00' }),
      '120 · 3011',
      '101 · 3011',
    ],
    [
      'gesetzliche Vollrente nach der Regelaltersgrenze',
      person({
        ...full,
        geburtsdatum: '1958-05-17',
        rvVerzicht: 'nein',
        versorgungswerk: 'befreit',
      }),
      employer({ agMonatsentgelt: '5000.00' }),
      '119 · 3021 (p)',
      '119 · 3321',
    ],
    [
      'nie versichert, nach der Regelaltersgrenze',
      person({
        geburtsdatum: '1958-05-17',
        rvNieVersichert: 'nieVersichert',
        rvVerzicht: 'nein',
        versorgungswerk: 'befreit',
      }),
      employer({ agMonatsentgelt: '3000.00' }),
      '101 · 1021 (p)',
      '101 · 1321',
    ],
    [
      'gesetzliche Vollrente vor der Regelaltersgrenze, im anderen Minijob befreit',
      person({
        ...full,
        geburtsdatum: '1962-05-01',
        renteSeit: '2025-06-01',
        artLautVereinbarung: 'minijob',
        rvBefreiungWunsch: 'nein',
        ...daneben(job(1, 'minijob', '100.00', { jobRvBefreit: 'ja' })),
      }),
      minijob(),
      '109 (p) · 6100 (p)',
      '109 · 6500',
    ],
    [
      'gesetzliche Vollrente vor der Regelaltersgrenze, Befreiung beantragt',
      person({
        ...full,
        geburtsdatum: '1962-05-01',
        renteSeit: '2025-06-01',
        versorgungswerk: 'beantragt',
      }),
      employer({ agMonatsentgelt: '5000.00' }),
      '120 · 3011',
      '120 · 3111 (p)',
    ],
  ],
};

/** The case as 1.3.0 can hear it: its question is missing there, its option was one with „erteilt“. */
const inFormer = (p: Answers): Answers =>
  Object.fromEntries(
    Object.entries(p)
      .filter(([id]) => id !== 'ruhendeBeschaeftigung')
      .map(([id, value]) => [id, value === 'beantragt' ? 'befreit' : value]),
  );

describe.each(Object.entries(CASES))('%s', (_title, rows) => {
  it.each(rows)('%s', (_name, p, a, was, now) => {
    expect(proposals(inFormer(p), a, before), '1.3.0').toBe(was);
    expect(proposals(p, a), '1.4.0').toBe(now);
  });

  it('proposes only combinations DEÜV Anlage 16 allows', () => {
    for (const [name, p, a] of rows) {
      const r = assess(p, a, form);
      const allowed = ANLAGE_16[r.pgr?.value ?? ''];
      [...(r.bgr?.value ?? '')].forEach((digit, i) => {
        expect(allowed?.[i], `${name}: ${r.pgr?.value ?? ''} · ${r.bgr?.value ?? ''}`).toContain(
          digit,
        );
      });
    }
  });
});

describe('ninth digit of the Tätigkeitsschlüssel', () => {
  const digit = (a: Answers, of = form) => {
    const shown = shownValue(
      assess(
        person({ schulabschluss: 'abitur', berufsabschluss: 'ohne' }),
        { agArbeitnehmerueberlassung: false, agKldb: '73282', ...a },
        of,
      ).taetigkeit,
    );
    return `${shown.replace(' (p)', '').at(-1) ?? ''}${shown.endsWith('(p)') ? ' (p)' : ''}`;
  };
  const atz = (more: Answers) =>
    employer({ agArbeitszeitmodell: 'altersteilzeit', agWochenstunden: null, ...more });

  it('takes a training and an internship with an end as fixed-term', () => {
    const azubi = training({ agAusbildungEnde: '2029-07-31' });
    expect(digit(azubi, before)).toBe('1');
    expect(digit(azubi)).toBe('3');
    expect(digit({ ...azubi, agArbeitszeitform: 'teilzeit' })).toBe('4');
    const praktisch = praktikum({
      agPraktikumArt: 'pflichtVorNach',
      agArbeitszeitform: 'vollzeit',
    });
    expect(digit(praktisch, before)).toBe('1');
    expect(digit(praktisch)).toBe('3');
  });

  it('asks for a check where a dual study is said to be open-ended', () => {
    const dual = training({
      agBeschaeftigungsart: 'dualesStudium',
      agAusbildungEnde: '2029-09-30',
    });
    expect(digit(dual, before)).toBe('1');
    expect(digit(dual)).toBe('1 (p)');
    expect(digit({ ...dual, agBefristet: true, agBefristetBis: '2029-09-30' })).toBe('3');
  });

  it('follows the model of the Altersteilzeit', () => {
    const block = atz({
      agAtzModell: 'block',
      agAtzVorherStunden: '40',
      agArbeitszeitform: 'teilzeit',
    });
    expect(digit(block, before)).toBe('2');
    expect(digit(block)).toBe('1 (p)');
    expect(digit({ ...block, agAtzVorherStunden: '38' })).toBe('1 (p)');
    expect(digit({ ...block, agAtzVorherStunden: '20' })).toBe('2 (p)');
    const teilzeit = atz({
      agAtzModell: 'teilzeit',
      agAtzVorherStunden: '40',
      agArbeitszeitform: 'vollzeit',
    });
    expect(digit(teilzeit, before)).toBe('1');
    expect(digit(teilzeit)).toBe('2');
  });
});

describe('questions of 1.4.0', () => {
  const asked = (answers: Answers, of = form) =>
    visibleFields(of.definition, 'person', person(answers) as never).map((f) => f.id);
  const field = (id: string) => fieldsById(form.definition).get(id);

  it('asks for the earlier jobs of the year before an internship nobody prescribes', () => {
    const answers = { artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig' };
    expect(asked(answers, before)).not.toContain('vorbeschJahr');
    expect(asked(answers)).toContain('vorbeschJahr');
    expect(asked({ ...answers, praktikumArt: 'unbekannt' })).toContain('vorbeschJahr');
    expect(asked({ ...answers, praktikumArt: 'pflicht' })).not.toContain('vorbeschJahr');
    expect(asked({ artLautVereinbarung: 'festeStelle' })).not.toContain('vorbeschJahr');
  });

  it('asks for the year of the start and for this employer too, never for „anderswo“', () => {
    for (const id of ['vorbeschJahr', 'vorbeschaeftigungen']) {
      const { question = '', help = '' } = field(id) ?? {};
      expect(`${question} ${help}`).not.toMatch(/anderswo|in diesem (Kalender)?[jJ]ahr/);
      expect(field(id)?.carryOver).toBe(false);
    }
    expect(field('vorbeschJahr')?.question).toContain('bei diesem Arbeitgeber');
    expect(field('vorbeschaeftigungen')?.help).toContain('Jahreswechsel');
  });

  it('asks for a job at rest only where the job may be short-term', () => {
    const rest = 'ruhendeBeschaeftigung';
    expect(asked({ artLautVereinbarung: 'aushilfe' })).toContain(rest);
    expect(asked({ artLautVereinbarung: 'aushilfe', elternzeitAnderswo: true })).not.toContain(
      rest,
    );
    expect(asked({ artLautVereinbarung: 'festeStelle' })).not.toContain(rest);
    expect(asked({ artLautVereinbarung: 'aushilfe', status: 'haushalt' })).not.toContain(rest);
    expect(field('status')?.help).toContain('unbezahltem Urlaub');
  });

  it('takes an exemption for the Versorgungswerk from no other questionnaire', () => {
    expect(field('versorgungswerk')?.carryOver).toBe(false);
    expect(asked({ versorgungswerk: 'beantragt' })).toContain('versorgungswerkName');
  });
});

describe('check hints of 1.4.0 on these questions', () => {
  it('names Berufsmäßigkeit for an internship', () => {
    expect(hints(praktikant(arbeitslos), drei())).toContain('praktikumBerufsmaessig');
    expect(hints(praktikant({ status: 'haushalt' }), drei())).not.toContain(
      'praktikumBerufsmaessig',
    );
    expect(hints(praktikant(arbeitslos), drei({ agPraktikumBis: '2026-12-31' }))).not.toContain(
      'praktikumBerufsmaessig',
    );
  });

  it('names it for a helper before a job, with an open plan, on leave and with a job at rest', () => {
    expect(hints(aushilfe(schulende('arbeit')), sommer())).toContain('kurzfristigNachSchule');
    expect(hints(aushilfe(schulende('offen')), sommer())).toContain('kurzfristigNachSchuleOffen');
    expect(
      hints(student({ urlaubssemester: true, artLautVereinbarung: 'aushilfe' }), sommer()),
    ).toContain('kurzfristigUrlaubssemester');
    expect(hints(aushilfe({ ruhendeBeschaeftigung: 'unbezahlterUrlaub' }), sommer())).toContain(
      'kurzfristigElternzeit',
    );
    expect(hints(aushilfe({ ruhendeBeschaeftigung: 'nein' }), sommer())).not.toContain(
      'kurzfristigElternzeit',
    );
  });

  // Audit 2026-12-25: the free text of „etwas anderes“ was named to nobody.
  it('sends the Kanzlei to the description of a status of its own, whatever the job', () => {
    for (const a of [sommer(), drei(), employer(), minijob()]) {
      expect(hints(aushilfe(absolvent), a)).toContain('situationSonstiges');
      expect(hints(aushilfe(), a)).not.toContain('situationSonstiges');
    }
    expect(hints(praktikant(absolvent), drei())).toContain('praktikumBerufsmaessig');
    const { reason } = assess(aushilfe(absolvent), sommer(), form).pgr ?? {};
    expect(reason).toMatch(/„etwas anderes“/);
  });

  // GfR 2026 B 2.3.3.2: berufsmäßig is only the time before a betriebliche Berufsbildung.
  it('tells training in a company from training at a school or another school', () => {
    const vor = (plan: string) => aushilfe(schulende(plan));
    expect(proposals(vor('ausbildung'), sommer())).toBe('101 (p) · 3111 (p)');
    for (const plan of ['studium', 'schule']) {
      expect(proposals(vor(plan), sommer()), plan).toBe('110 · 0000');
      expect(hints(vor(plan), sommer()).filter((id) => id.includes('NachSchule'))).toEqual([]);
    }
    const labels = fieldsById(form.definition)
      .get('planNachSchule')
      ?.options?.map((o) => o.label);
    expect(labels).toContain(
      'Betriebliche Ausbildung (mit Ausbildungsvertrag) oder duales Studium',
    );
    for (const id of ['kurzfristigNachSchule', 'kurzfristigNachSchuleOffen']) {
      const hint = form.definition.checkHints?.find((h) => h.id === id);
      expect(hint?.message, id).toMatch(/betriebliche[rn]? Ausbildung/);
    }
  });

  it('names an exemption without another Minijob and an open application', () => {
    const said = (more: Answers) =>
      hints(
        person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'schonBefreit', ...more }),
        minijob(),
      );
    expect(said({})).toContain('schonBefreitOhneMinijob');
    expect(said(daneben(job(1, 'minijob', '100.00')))).not.toContain('schonBefreitOhneMinijob');
    expect(hints(person({ versorgungswerk: 'beantragt' }), employer())).toContain(
      'versorgungswerkBeantragt',
    );
  });
});

// Unständig beschäftigt (117, 118): under a week, neither short-term nor a Minijob. "svpflichtig" was
// always excluded, a job entered as a short-term one got 101 · 3111 (audit 2026-12-24; case BA-01).
describe('an Aushilfe of less than a week that is none', () => {
  /** Monday 02.03. to Friday 06.03.2026 on three days. */
  const woche = (more: Answers = {}) =>
    shortTerm({
      agBeschaeftigungsbeginn: '2026-03-02',
      agKurzfristigBis: '2026-03-06',
      agBefristetBis: '2026-03-06',
      agKurzfristigArbeitstage: '3',
      agMonatsentgelt: '1000.00',
      ...more,
    });
  const bisSonntag = { agKurzfristigBis: '2026-03-08', agBefristetBis: '2026-03-08' };
  // Four months of short-term work before: the time limit is used up.
  const vierMonate = frueher('2026-01-02', '2026-04-30', '80');
  const imMai = {
    agBeschaeftigungsbeginn: '2026-05-04',
    agKurzfristigBis: '2026-05-08',
    agBefristetBis: '2026-05-08',
  };

  it.each<[string, Answers, Answers, string[], string]>([
    ['BA-01, arbeitsuchend', arbeitslos, woche(), ['unstaendigBerufsmaessig'], '– · –'],
    ['in Elternzeit', elternzeit, woche(), ['unstaendigBerufsmaessig'], '– · –'],
    ['Zeitgrenze verbraucht', vierMonate, woche(imMai), ['unstaendigAushilfe'], '– · –'],
    ['nicht berufsmäßig', { status: 'haushalt' }, woche(), [], '110 · 0000'],
    ['ohne Hauptbeschäftigung', {}, woche(), [], '110 (p) · 0000 (p)'],
    [
      'arbeitsuchend, bis zur Grenze',
      arbeitslos,
      woche({ agMonatsentgelt: '500.00' }),
      [],
      '110 · 0000',
    ],
    [
      'Zeitgrenze verbraucht, bis zur Grenze: Minijob',
      vierMonate,
      woche({ ...imMai, agMonatsentgelt: '500.00' }),
      [],
      '109 (p) · 6100',
    ],
    ['arbeitsuchend, sieben Tage', arbeitslos, woche(bisSonntag), [], '101 (p) · 3111 (p)'],
  ])('%s', (_case, answers, job, excluded, proposed) => {
    expect(exclusions(aushilfe(answers), job)).toEqual(excluded);
    expect(proposals(aushilfe(answers), job)).toBe(proposed);
  });

  it('waits for the person where the employer comes first', () => {
    expect(exclusions({}, woche())).toEqual([]);
  });

  it('only points to it in a Minijob and where Berufsmäßigkeit is open', () => {
    const urlaub = student({ urlaubssemester: true, artLautVereinbarung: 'aushilfe' });
    expect(exclusions(urlaub, woche())).toEqual([]);
    expect(hints(urlaub, woche())).toContain('unstaendigMoeglich');
    // No other job, an open plan after school and "sonstiges" leave it open too (audit 2026-12-25).
    expect(hints(aushilfe(), woche())).toContain('unstaendigMoeglich');
    for (const status of ['schulende', 'sonstiges']) {
      const offen = aushilfe({ status, planNachSchule: 'offen' });
      expect(exclusions(offen, woche()), status).toEqual([]);
      expect(hints(offen, woche()), status).toContain('unstaendigMoeglich');
    }
    for (const klar of [{ status: 'haushalt' }, daneben(job(1, 'svpflichtig', '3000.00'))]) {
      expect(hints(aushilfe(klar), woche())).not.toContain('unstaendigMoeglich');
    }
    const kurz = { agBefristet: true, agBefristetBis: '2026-03-05', agMonatsentgelt: '900.00' };
    expect(exclusions(person(arbeitslos), minijob(kurz))).toEqual([]);
    expect(hints(person(arbeitslos), minijob(kurz))).toContain('unstaendigMoeglich');
    expect(
      hints(person(arbeitslos), minijob({ ...kurz, agBefristetBis: '2026-03-31' })),
    ).not.toContain('unstaendigMoeglich');
  });
});

// A prescribed internship during the studies is free and a voluntary one or a Werkstudent job of a few
// days short-term, so none of them is unständig (audit 2026-12-24).
describe('a student job of less than a week', () => {
  const kurz = { agBefristet: true, agBefristetBis: '2026-03-03', agMonatsentgelt: '900.00' };
  const dreiTage = (agPraktikumArt: string, more: Answers = {}) =>
    praktikum({ agPraktikumArt, agPraktikumBis: '2026-03-03', ...kurz, ...more });
  const messe = (more: Answers = {}) => werkstudent({ ...kurz, ...more });
  const vierMonate = frueher('2025-11-01', '2026-02-28', '80');
  const imMai = {
    agBeschaeftigungsbeginn: '2026-05-04',
    agPraktikumBis: '2026-05-08',
    agBefristetBis: '2026-05-08',
  };
  const verbraucht = frueher('2026-01-02', '2026-04-30', '80');

  it.each<[string, Answers, Answers, string[], string]>([
    ['vorgeschrieben im Studium', student(), dreiTage('pflichtStudium'), [], '190 · 0000'],
    ['freiwillig', student(), dreiTage('freiwillig'), [], '110 · 0000'],
    [
      'Orientierung, kein Studium',
      person({ status: 'haushalt' }),
      dreiTage('orientierung'),
      [],
      '110 · 0000',
    ],
    ['Werkstudent', student(), messe(), [], '110 · 0000'],
    [
      'Werkstudent, Zeit im Vorjahr',
      student({ artLautVereinbarung: 'werkstudent', ...vierMonate }),
      messe(),
      [],
      '110 · 0000',
    ],
    [
      'Werkstudent im Urlaubssemester: nur Hinweis',
      student({ urlaubssemester: true }),
      messe(),
      [],
      '101 (p) · 3111 (p)',
    ],
    [
      'vorgeschrieben im Studium, aber nicht eingeschrieben',
      person(),
      dreiTage('pflichtStudium'),
      ['unstaendigPflichtpraktikum'],
      '– · –',
    ],
    ['Vorpraktikum', person(), dreiTage('pflichtVorNach'), ['unstaendig'], '– · –'],
    [
      'freiwillig, arbeitsuchend',
      person({ artLautVereinbarung: 'praktikum', ...arbeitslos }),
      dreiTage('freiwillig'),
      ['unstaendigStudentenjobBerufsmaessig'],
      '– · –',
    ],
    [
      'freiwillig, Zeitgrenze verbraucht',
      student({ artLautVereinbarung: 'praktikum', ...verbraucht }),
      dreiTage('freiwillig', imMai),
      ['unstaendigStudentenjob'],
      '– · –',
    ],
    [
      'Werkstudent, Zeitgrenze verbraucht',
      student({ artLautVereinbarung: 'werkstudent', ...verbraucht }),
      messe(imMai),
      ['unstaendigStudentenjob'],
      '– · –',
    ],
  ])('%s', (_case, answers, job, excluded, proposed) => {
    expect(exclusions(answers, job)).toEqual(excluded);
    expect(proposals(answers, job)).toBe(proposed);
  });

  it('waits for the person where the employer comes first', () => {
    expect(exclusions({}, dreiTage('pflichtStudium'))).toEqual([]);
    expect(exclusions({}, dreiTage('freiwillig'))).toEqual([]);
    expect(exclusions({}, messe())).toEqual([]);
  });

  it('points to it in the Urlaubssemester', () => {
    const urlaub = student({ urlaubssemester: true });
    expect(hints(urlaub, messe())).toContain('unstaendigMoeglich');
    expect(hints(urlaub, dreiTage('freiwillig'))).toContain('unstaendigMoeglich');
    expect(hints(student(), messe())).not.toContain('unstaendigMoeglich');
  });
});

// With the kind still open nobody has said that the job is insured (audit 2026-12-24).
describe('a job of less than a week whose kind is still open', () => {
  const offen = (agBefristetBis: string) =>
    employer({ agBeschaeftigungsart: 'pruefen', agBefristet: true, agBefristetBis });

  it('is not excluded as unständig, only pointed to', () => {
    expect(exclusions(person(), offen('2026-03-06'))).toEqual([]);
    expect(proposals(person(), offen('2026-03-06'))).toMatch(/^prüfen \(p\)/);
    expect(hints(person(), offen('2026-03-06'))).toContain('unstaendigMoeglich');
    expect(hints(person(), offen('2026-03-07'))).not.toContain('unstaendigMoeglich');
  });

  it('is excluded once the employer calls it insured', () => {
    const insured = { ...offen('2026-03-06'), agBeschaeftigungsart: 'svpflichtig' };
    expect(exclusions(person(), insured)).toEqual(['unstaendigVersicherungspflichtig']);
  });
});

// GfR 2026 B 2.2.2.2: a Freiwilligendienst is a main employment; B 2.2.2.3: next to the freiwilliger
// Wehrdienst the Minijobs are added up among themselves only (audit 2026-12-24).
describe('a second Minijob during a service', () => {
  const dienst = (...jobs: unknown[]) =>
    person({
      status: 'dienst',
      dienstBis: '2026-08-31',
      artLautVereinbarung: 'minijob',
      rvBefreiungWunsch: 'nein',
      ...daneben(...jobs),
    });
  const fsj = job(2, 'freiwilligendienst', '450.00');
  const hier = minijob({ agMonatsentgelt: '300.00' });

  it('is added to the Freiwilligendienst, free in the unemployment insurance', () => {
    for (const other of ['200.00', '400.00']) {
      const answers = dienst(job(1, 'minijob', other), fsj);
      expect(proposals(answers, hier), other).toBe('101 (p) · 1101 (p)');
      expect(hints(answers, hier)).not.toContain('dienstNebenMinijob');
    }
    expect(proposals(dienst(fsj), hier)).toBe('109 · 6100');
  });

  it('asks for a check where the person names the service only as the status', () => {
    const zusammenUeber = dienst(job(1, 'minijob', '400.00'));
    expect(proposals(zusammenUeber, hier)).toBe('101 (p) · 1111 (p)');
    expect(assess(zusammenUeber, hier, form).bgr?.detail.join(' ')).toContain('1101');
    expect(hints(zusammenUeber, hier)).toContain('dienstNebenMinijob');
    expect(hints(dienst(job(1, 'minijob', '200.00')), hier)).toContain('dienstNebenMinijob');
    const hauptjob = employer({ agMonatsentgelt: '1000.00' });
    expect(proposals(zusammenUeber, hauptjob)).toBe('101 · 1111');
  });

  it('keeps the Übergangsbereich away from a job next to a Freiwilligendienst', () => {
    const answers = person(daneben(fsj));
    const result = assess(answers, employer({ agMonatsentgelt: '1000.00' }), form).uebergang;
    expect(shownValue(result)).toBe('0');
  });
});

// Whether this job is the main one follows its regular pay, one-off payments included: with 11.000 € a
// year next to 600 € a month the first Minijob elsewhere is not added (audit 2026-12-24).
describe('a main job only with its one-off payments', () => {
  const answers = person(daneben(job(1, 'minijob', '600.00')));
  const mit = (ezBetrag: string) =>
    employer({
      agMonatsentgelt: '600.00',
      agEinmalzahlungen: [
        { rowId: 'r1', ezArt: 'bonus', ezBetrag, ezMonat: '12', ezAnspruch: true },
      ],
    });

  it.each([
    ['1.3.0', before, '1 (p)'],
    ['1.4.0', form, '1'],
  ])(
    'is in the Übergangsbereich without the first Minijob elsewhere (%s)',
    (_version, of, alone) => {
      expect(shownValue(assess(answers, mit('11000.00'), of).uebergang)).toBe(alone);
      const { uebergang } = assess(answers, mit('1200.00'), of);
      expect(shownValue(uebergang)).toBe(alone);
      expect(uebergang?.detail.join(' ')).toContain('12 × 600,00 €');
      expect(uebergang?.detail.join(' ')).toContain('nicht mitgerechnet: der zuerst aufgenommene');
    },
  );
});

describe('named tests of 1.4.0', () => {
  const base = ['500.00', null, null, null, '2026-03-01'];
  const run = (fn: string, arts: string[], pays: string[], ...more: unknown[]) =>
    HINT_TESTS[fn]?.run([
      ...base,
      arts,
      pays,
      arts.map(() => '2025-01-01'),
      null,
      null,
      null,
      ...more,
    ] as never);

  it('leaves the main job at rest out, unless there are two', () => {
    const arts = ['svpflichtig', 'minijob'];
    expect(run('geringfuegigEntlohnt', arts, ['0.00', '100.00'])).toMatchObject({ holds: false });
    // Whether it really rests, only the person knows: always a check (Tobias 2026-12-25).
    for (const pay of ['0.00', '3000.00']) {
      expect(run('geringfuegigEntlohnt', arts, [pay, '100.00'], true)).toMatchObject({
        holds: true,
        uncertain: true,
      });
    }
    expect(
      run('geringfuegigEntlohnt', ['svpflichtig', ...arts], ['0.00', '900.00', '100.00'], true),
    ).toMatchObject({ holds: false, uncertain: true });
  });

  it('counts the job at rest neither in the Übergangsbereich', () => {
    const above = (leave: boolean | null) =>
      HINT_TESTS.imUebergangsbereich?.run([
        '700.00',
        ...base.slice(1),
        ['svpflichtig'],
        ['3000.00'],
        ['2025-01-01'],
        null,
        null,
        null,
        leave,
      ] as never);
    expect(above(null)).toMatchObject({ holds: false });
    expect(above(true)).toMatchObject({ holds: true, uncertain: true });
  });

  it('tells an exempt other Minijob from none', () => {
    const fn = 'geringfuegigEntlohntNebenBefreitemMinijob';
    expect(run(fn, ['minijob'], ['100.00'], null, ['ja'])).toMatchObject({ holds: true });
    expect(run(fn, ['minijob'], ['100.00'], null, ['nein'])).toMatchObject({ holds: false });
    expect(run(fn, ['minijob'], ['200.00'], null, ['ja'])).toMatchObject({ holds: false });
    expect(run(fn, ['svpflichtig'], ['100.00'], null, ['ja'])).toMatchObject({ holds: false });
    const none = 'geringfuegigEntlohntOhneAnderenMinijob';
    expect(run(none, [], [], null, [])).toMatchObject({ holds: true });
    expect(run(none, ['minijob'], ['100.00'], null, ['ja'])).toMatchObject({ holds: false });
  });
});
