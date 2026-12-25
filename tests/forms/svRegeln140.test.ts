// Personalfragebogen 1.4.0: the SV proposals corrected after the audit of December 2026. Each case
// names what 1.3.0 (published, frozen) proposes and what 1.4.0 must propose; the reasons stand in
// docs/rechtliches.md. "(p)" = "bitte prüfen". Fictitious persons. Not legal advice.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { visibleFields } from '../../src/logic/form';
import { HINT_TESTS } from '../../src/logic/hints';
import { ANLAGE_16 } from '../support/anlage16';
import { readJson } from '../support/formFiles';
import {
  actual,
  assess,
  masked,
  shownValue,
  wanted,
  type Answers,
  type Expected,
} from '../support/svCase';
import {
  allowance,
  before,
  employer,
  form,
  full,
  hints,
  minijob,
  person,
  praktikum,
  proposals,
  selfEmployed,
  shortTerm,
  student,
  training,
  vorruhestand,
  werkstudent,
} from '../support/svRegeln';

type Row = [string, Answers, Answers, string, string];

/** Answers of a student that the pension adds. */
const early = { bezugRente: true, rentenart: 'altersvoll' };
const workPension = {
  geburtsdatum: '1955-05-05',
  bezugRente: true,
  rentenart: 'versorgungswerkAlter',
  rvVerzicht: 'nein',
};
const PKV = { krankenversicherung: 'privat', pkvBestand2002: 'nein', gkvLetzte5Jahre: 'ja' };
const SECOND_YEAR = { agAnlass: 'aenderung', agBeschaeftigungsbeginn: '2026-08-01' };

const CASES: Record<string, Row[]> = {
  'hauptberuflich Selbständige sind nicht kv-pflichtig (§ 5 Abs. 5 SGB V)': [
    ['gesetzlich', person(selfEmployed), employer(), '101 · 1111', '101 · 0110 (p)'],
    [
      'privat, unverändert',
      person({ ...selfEmployed, krankenversicherung: 'privat' }),
      employer(),
      '101 · 0110 (p)',
      '101 · 0110 (p)',
    ],
    [
      'nur nebenbei selbständig',
      person({ status: 'selbstaendig', selbstHauptberuf: false }),
      employer(),
      '101 · 1111',
      '101 · 1111',
    ],
    ['im Minijob bleibt es bei 6', person(selfEmployed), minijob(), '109 · 6100', '109 · 6100'],
  ],
  'Geringverdienergrenze und „ohne Entgelt“ folgen dem Betrag, nicht der Entgeltart': [
    [
      'Ausbildung, Monatsentgelt 300 €',
      person(),
      training({ agMonatsentgelt: '300.00' }),
      '102 · 1111',
      '121 · 1111',
    ],
    [
      'Ausbildung, Stundenlohn, 300 € erwartet',
      person(),
      training({
        agEntgeltArt: 'stundenlohn',
        agStundenlohn: '3.00',
        agMonatsentgelt: null,
        agErwartetMonat: '300.00',
      }),
      '102 · 1111',
      '121 · 1111',
    ],
    [
      'duales Studium, Monatsentgelt 325 €',
      person(),
      training({ agBeschaeftigungsart: 'dualesStudium', agMonatsentgelt: '325.00' }),
      '102 · 1111',
      '121 · 1111',
    ],
    [
      'Ausbildung, 325,01 €',
      person(),
      training({ agMonatsentgelt: '325.01' }),
      '102 · 1111',
      '102 · 1111',
    ],
    [
      'Ausbildung, 0 €',
      person(),
      training({ agMonatsentgelt: '0.00' }),
      '102 · 1111',
      '102 · 0110',
    ],
    [
      'Ausbildung, „kein Arbeitsentgelt“',
      person(),
      training({ agEntgeltArt: 'keines', agMonatsentgelt: null }),
      '102 · 1111',
      '102 · 0110 (p)',
    ],
    [
      'Vorpraktikum, Ausbildungsvergütung 300 €',
      person(),
      praktikum({
        agPraktikumArt: 'pflichtVorNach',
        agMonatsentgelt: null,
        ...allowance('300.00'),
      }),
      '105 · 1111',
      '121 · 1111',
    ],
    [
      'Vorpraktikum, Ausbildungsvergütung 0 €',
      person(),
      praktikum({ agPraktikumArt: 'pflichtVorNach', agMonatsentgelt: null, ...allowance('0.00') }),
      '105 · 1111',
      '105 · 0110',
    ],
  ],
  'Werkstudentenregel nur für ordentlich Studierende': [
    [
      'berufsbegleitend oder dual',
      student({ studienArt: 'dual' }),
      werkstudent(),
      '106 · 0100',
      '101 (p) · 1111 (p)',
    ],
    [
      'Urlaubssemester',
      student({ urlaubssemester: true }),
      werkstudent(),
      '106 · 0100',
      '101 (p) · 1111 (p)',
    ],
    [
      'Promotion',
      student({ studienArt: 'promotion' }),
      werkstudent(),
      '106 · 0100',
      '101 (p) · 1111 (p)',
    ],
    ['kein Studium angegeben', person(), werkstudent(), '106 · 0100', '101 (p) · 1111 (p)'],
    [
      'Teilzeitstudium',
      student({ studienArt: 'teilzeit' }),
      werkstudent(),
      '106 · 0100',
      '106 (p) · 0100 (p)',
    ],
    [
      'Teilzeitstudium, 25 Stunden',
      student({ studienArt: 'teilzeit' }),
      werkstudent({ agVorlesungszeitStunden: '25.00', agRandzeiten: false }),
      '101 · 1111',
      '101 · 1111',
    ],
    ['Vollzeitstudium, unverändert', student(), werkstudent(), '106 · 0100', '106 · 0100'],
    [
      'freiwilliges Praktikum im Urlaubssemester',
      student({ urlaubssemester: true }),
      praktikum(),
      '106 (p) · 0100',
      '101 (p) · 1111 (p)',
    ],
    [
      'Urlaubssemester, befreit für das Versorgungswerk',
      student({ urlaubssemester: true, versorgungswerk: 'befreit' }),
      werkstudent(),
      '190 · 0000',
      '101 (p) · 1011 (p)',
    ],
    [
      'mehr als 25 Fachsemester',
      student({ fachsemester: '26' }),
      werkstudent(),
      '101 (p) · 1111',
      '101 (p) · 1111 (p)',
    ],
  ],
  'Regelaltersgrenze: frei erst nach Ablauf des Monats': [
    [
      'erreicht am 14.07.2026, Beginn 20.07.2026',
      person({ ...full, geburtsdatum: '1960-03-15', ragErreicht: 'ja', rvVerzicht: 'nein' }),
      employer({ agBeschaeftigungsbeginn: '2026-07-20' }),
      '119 · 3321 (p)',
      '120 · 3111',
    ],
    [
      'erreicht am 01.01.2026, Beginn 02.01.2026',
      person({ ...full, geburtsdatum: '1959-11-02', rvVerzicht: 'nein' }),
      employer({ agBeschaeftigungsbeginn: '2026-01-02' }),
      '119 · 3321 (p)',
      '120 · 3111',
    ],
    [
      'Beginn am Ersten des Folgemonats',
      person({ ...full, geburtsdatum: '1960-03-15', ragErreicht: 'ja', rvVerzicht: 'nein' }),
      employer({ agBeschaeftigungsbeginn: '2026-08-01' }),
      '119 · 3321 (p)',
      '119 · 3321',
    ],
    [
      'mit Verzicht',
      person({ ...full, geburtsdatum: '1960-03-15', ragErreicht: 'ja', rvVerzicht: 'ja' }),
      employer({ agBeschaeftigungsbeginn: '2026-08-01' }),
      '120 · 3121 (p)',
      '120 · 3121',
    ],
    [
      'Minijob im Monat des Erreichens',
      person({ ...full, geburtsdatum: '1960-03-15', ragErreicht: 'ja', rvVerzicht: 'nein' }),
      minijob({ agBeschaeftigungsbeginn: '2026-07-20' }),
      '109 · 6500',
      '109 · 6100',
    ],
    [
      'Pension wegen Alters ist an keinen Monat gebunden',
      person({
        status: 'ruhestand',
        bezugPension: true,
        pensionArt: 'alter',
        beamtBeihilfe: false,
        geburtsdatum: '1960-03-15',
        ragErreicht: 'ja',
        rvVerzicht: 'nein',
      }),
      employer({ agBeschaeftigungsbeginn: '2026-07-20' }),
      '119 · 3321 (p)',
      '119 · 3311',
    ],
  ],
  'Regelaltersgrenze: Das Geburtsdatum entscheidet, ein Widerspruch wird geprüft': [
    [
      'erreicht, Angabe „Nein“',
      person({ ...full, geburtsdatum: '1960-03-15', ragErreicht: 'nein' }),
      employer({ agBeschaeftigungsbeginn: '2026-09-01' }),
      '120 · 3121 (p)',
      '119 (p) · 3321 (p)',
    ],
    [
      'erreicht, „Weiß ich nicht“',
      person({ ...full, geburtsdatum: '1960-03-15', ragErreicht: 'unbekannt' }),
      employer({ agBeschaeftigungsbeginn: '2026-09-01' }),
      '120 · 3121 (p)',
      '119 (p) · 3321 (p)',
    ],
    [
      'noch nicht erreicht, Angabe „Ja“',
      person({ ...full, geburtsdatum: '1960-08-15', ragErreicht: 'ja', rvVerzicht: 'nein' }),
      employer({ agBeschaeftigungsbeginn: '2026-07-01' }),
      '119 · 3311',
      '120 (p) · 3111 (p)',
    ],
    [
      'noch nicht erreicht, Angabe „Nein“: einig',
      person({ ...full, geburtsdatum: '1960-08-15', ragErreicht: 'nein' }),
      employer({ agBeschaeftigungsbeginn: '2026-07-01' }),
      '120 · 3111',
      '120 · 3111',
    ],
    [
      'Minijob, erreicht, Angabe „Nein“',
      person({
        ...full,
        geburtsdatum: '1960-03-15',
        ragErreicht: 'nein',
        artLautVereinbarung: 'minijob',
        rvBefreiungWunsch: 'nein',
      }),
      minijob({ agBeschaeftigungsbeginn: '2026-09-01' }),
      '109 · 6100',
      '109 · 6500 (p)',
    ],
    [
      'ohne Rente, erreicht, Angabe „Nein“: nach früherer Versicherung nicht gefragt',
      person({ geburtsdatum: '1960-03-15', ragErreicht: 'nein' }),
      employer({ agBeschaeftigungsbeginn: '2026-09-01' }),
      '101 · 1121 (p)',
      '101 · 1121 (p)',
    ],
  ],
  'Studierende in einer versicherungspflichtig vorgesehenen Beschäftigung': [
    [
      'für das Versorgungswerk befreit, 18 Stunden',
      student({ versorgungswerk: 'befreit' }),
      employer({ agMonatsentgelt: '1200.00' }),
      '101 · 1011',
      '190 (p) · 0000 (p)',
    ],
    [
      'befreit, als Minijob über der Grenze vorgesehen',
      student({ versorgungswerk: 'befreit' }),
      minijob({ agMonatsentgelt: '1200.00' }),
      '101 (p) · 1011',
      '190 (p) · 0000 (p)',
    ],
    [
      'Wochenstunden unbekannt',
      student(),
      employer({
        agMonatsentgelt: '1200.00',
        agArbeitszeitmodell: 'anderes',
        agWochenstunden: null,
      }),
      '101 · 1111',
      '101 (p) · 1111 (p)',
    ],
    [
      'Wochenstunden unbekannt, als Minijob über der Grenze vorgesehen',
      student(),
      minijob({
        agMonatsentgelt: '1200.00',
        agArbeitszeitmodell: 'anderes',
        agWochenstunden: null,
      }),
      '101 (p) · 1111',
      '101 (p) · 1111 (p)',
    ],
    [
      'Wochenstunden unbekannt, aber Vollzeit',
      student(),
      employer({
        agArbeitszeitmodell: 'anderes',
        agWochenstunden: null,
        agArbeitszeitform: 'vollzeit',
      }),
      '101 · 1111',
      '101 · 1111',
    ],
    [
      'Schicht: 72 Stunden in 4 Wochen = 18',
      student(),
      employer({
        agMonatsentgelt: '1200.00',
        agArbeitszeitmodell: 'schicht',
        agWochenstunden: null,
        agZyklusWochen: '4',
        agStundenZyklus: '72.00',
      }),
      '101 · 1111',
      '106 (p) · 0100 (p)',
    ],
    [
      'Schicht: 96 Stunden in 4 Wochen = 24',
      student(),
      employer({
        agMonatsentgelt: '1200.00',
        agArbeitszeitmodell: 'schicht',
        agWochenstunden: null,
        agZyklusWochen: '4',
        agStundenZyklus: '96.00',
      }),
      '101 · 1111',
      '101 · 1111',
    ],
  ],
  'Studierende in einer Aushilfe, die nicht kurzfristig ist': [
    ['18 Stunden', student(), shortTerm(), '101 (p) · 1111', '106 (p) · 0100 (p)'],
    [
      '18 Stunden, befreit',
      student({ versorgungswerk: 'befreit' }),
      shortTerm(),
      '101 (p) · 1011',
      '190 (p) · 0000 (p)',
    ],
    [
      '30 Stunden',
      student(),
      shortTerm({ agWochenstunden: '30.00' }),
      '101 (p) · 1111',
      '101 (p) · 1111',
    ],
    [
      'kurzfristig bleibt kurzfristig',
      student({ artLautVereinbarung: 'aushilfe', vorbeschJahr: false }),
      shortTerm({
        agKurzfristigBis: '2026-04-30',
        agBefristetBis: '2026-04-30',
        agKurzfristigArbeitstage: '40',
      }),
      '110 · 0000',
      '110 · 0000',
    ],
  ],
  'Werkstudent mit Minijob-Entgelt: arbeitslosenversicherungsfrei (§ 27 Abs. 2 SGB III)': [
    [
      'berufsbegleitend oder dual',
      student({ studienArt: 'dual' }),
      werkstudent({ agMonatsentgelt: '500.00' }),
      '109 · 6100',
      '109 · 6100',
    ],
    [
      '25 Stunden',
      student(),
      werkstudent({
        agMonatsentgelt: '500.00',
        agVorlesungszeitStunden: '25.00',
        agRandzeiten: false,
      }),
      '109 · 6110',
      '109 · 6100',
    ],
  ],
  'Vorruhestandsgeld: PV folgt der KV, 9 für freiwillig Versicherte': [
    [
      'privat',
      person({ krankenversicherung: 'privat' }),
      vorruhestand(),
      '108 · 0101 (p)',
      '108 · 0100 (p)',
    ],
    [
      'über der JAEG, Firmenzahler',
      person(),
      vorruhestand({
        agVorruhestandBetrag: '7000.00',
        agUeberJaeg: true,
        agFirmenzahler: 'firmenzahler',
      }),
      '108 · 3101 (p)',
      '108 · 9101 (p)',
    ],
    [
      'über der JAEG, Selbstzahler',
      person(),
      vorruhestand({
        agVorruhestandBetrag: '7000.00',
        agUeberJaeg: true,
        agFirmenzahler: 'selbstzahler',
      }),
      '108 · 3101 (p)',
      '108 · 0101 (p)',
    ],
    [
      'über der JAEG ohne Angabe des Arbeitgebers',
      person(),
      vorruhestand({ agVorruhestandBetrag: '7000.00' }),
      '108 · 3101 (p)',
      '108 · 9101 (p)',
    ],
    [
      'Beihilfe, gesetzlich versichert',
      person({ status: 'beamter', beamtBeihilfe: true }),
      vorruhestand(),
      '108 · 3100 (p)',
      '108 · 0100 (p)',
    ],
    [
      'versicherungspflichtig, unverändert',
      person(),
      vorruhestand(),
      '108 · 3101 (p)',
      '108 · 3101 (p)',
    ],
  ],
  'Pension wegen Dienstunfähigkeit: kein Krankengeld (§ 50 Abs. 1 S. 1 Nr. 2 SGB V)': [
    [
      'gesetzlich, ohne Beihilfe',
      person({
        status: 'ruhestand',
        bezugPension: true,
        pensionArt: 'dienstunfaehigkeit',
        beamtBeihilfe: false,
      }),
      employer({ agMonatsentgelt: '2500.00' }),
      '101 · 1111',
      '101 · 3111',
    ],
    [
      'mit Beihilfe, unverändert',
      person({
        status: 'ruhestand',
        bezugPension: true,
        pensionArt: 'dienstunfaehigkeit',
        beamtBeihilfe: true,
      }),
      employer(),
      '101 · 0110',
      '101 · 0110',
    ],
  ],
  'Entgelterhöhung über die JAEG: Pflicht bis zum Jahresende (§ 6 Abs. 4 SGB V)': [
    ...(['nichtFreiwillig', 'unbekannt'].map((agFirmenzahler) => [
      `Änderung, ${agFirmenzahler}`,
      person(),
      raise({ agFirmenzahler }),
      '101 · 9111 (p)',
      '101 · 1111 (p)',
    ]) satisfies Row[]),
    [
      'Änderung, schon freiwillig versichert (Firmenzahler)',
      person(),
      raise({ agFirmenzahler: 'firmenzahler' }),
      '101 · 9111',
      '101 · 9111',
    ],
    [
      'Neueinstellung, unverändert',
      person(),
      raise({ agAnlass: 'neueinstellung', agFirmenzahler: 'unbekannt' }),
      '101 · 9111 (p)',
      '101 · 9111 (p)',
    ],
  ],
  'Zweite Hauptbeschäftigung, erst zusammen über der JAEG: Pflicht bis zum Jahresende (§ 6 Abs. 4 SGB V)':
    [
      [
        'privat, 5.000 € und hier 1.500 €',
        person({ ...PKV, ...secondJob('5000.00') }),
        employer({ agMonatsentgelt: '1500.00' }),
        '101 · 0110',
        '101 · 1111 (p)',
      ],
      [
        'anderweitig versichert',
        person({ ...PKV, krankenversicherung: 'anderweitig', ...secondJob('6000.00') }),
        employer({ agMonatsentgelt: '1500.00' }),
        '101 · 0110',
        '101 · 1111 (p)',
      ],
      [
        'zurzeit nicht versichert',
        person({ krankenversicherung: 'keine', ...secondJob('6000.00') }),
        employer({ agMonatsentgelt: '1500.00' }),
        '101 · 0111 (p)',
        '101 · 1111 (p)',
      ],
      [
        'privat, Pension wegen Dienstunfähigkeit: ohne Krankengeld',
        person({
          ...PKV,
          status: 'ruhestand',
          bezugPension: true,
          pensionArt: 'dienstunfaehigkeit',
          beamtBeihilfe: false,
          ...secondJob('5000.00'),
        }),
        employer({ agMonatsentgelt: '1500.00' }),
        '101 · 0110',
        '101 · 3111 (p)',
      ],
      ...(
        [
          ['nichtFreiwillig', '9111 (p)', '1111 (p)'],
          ['firmenzahler', '9111', '9111 (p)'],
          ['selbstzahler', '0111', '0111 (p)'],
        ] as const
      ).map(([agFirmenzahler, was, now]): Row => [
        `gesetzlich, ${agFirmenzahler}`,
        person(secondJob('6000.00')),
        employer({ agMonatsentgelt: '1500.00', agUeberJaeg: true, agFirmenzahler }),
        `101 · ${was}`,
        `101 · ${now}`,
      ]),
      [
        'hier allein über der Grenze',
        person({ ...PKV, ...secondJob('1500.00') }),
        employer({ agMonatsentgelt: '6500.00' }),
        '101 · 0110',
        '101 · 0110',
      ],
      [
        'die andere allein über der Grenze',
        person({ ...PKV, ...secondJob('6500.00') }),
        employer({ agMonatsentgelt: '1500.00' }),
        '101 · 0110',
        '101 · 0110',
      ],
      [
        'befreit',
        person({ ...PKV, kvBefreiung: 'ja', ...secondJob('5000.00') }),
        employer({ agMonatsentgelt: '1500.00' }),
        '101 · 0110 (p)',
        '101 · 0110 (p)',
      ],
      [
        'hauptberuflich selbständig',
        person({ ...PKV, ...selfEmployed, ...secondJob('5000.00') }),
        employer({ agMonatsentgelt: '1500.00' }),
        '101 · 0110',
        '101 · 0110 (p)',
      ],
      [
        'ab 55 ohne gesetzliche Versicherung in den letzten fünf Jahren',
        person({
          ...PKV,
          geburtsdatum: '1966-05-17',
          gkvLetzte5Jahre: 'nein',
          ...secondJob('5000.00'),
        }),
        employer({ agMonatsentgelt: '1500.00' }),
        '101 · 0110',
        '101 · 0110 (p)',
      ],
    ],
  'Praktikum unter zehn Wochen: Das Ende zählt auch ohne „befristet“ (§ 44 Abs. 2 S. 1 Nr. 3 SGB V)':
    [
      ...([false, true].map((agBefristet) => [
        `Vorpraktikum, befristet: ${agBefristet ? 'Ja' : 'Nein'}`,
        person({ status: 'schulende', artLautVereinbarung: 'praktikum' }),
        praktikum({
          agPraktikumArt: 'pflichtVorNach',
          agMonatsentgelt: '900.00',
          agPraktikumBis: '2026-04-11',
          agBefristet,
          ...(agBefristet ? { agBefristetBis: '2026-04-11' } : {}),
        }),
        agBefristet ? '105 · 3111 (p)' : '105 · 1111',
        '105 · 3111 (p)',
      ]) satisfies Row[]),
      [
        'freiwillig, arbeitslos gemeldet',
        person({ status: 'arbeitslos', artLautVereinbarung: 'praktikum' }),
        praktikum({ agMonatsentgelt: '900.00', agPraktikumBis: '2026-04-11' }),
        '110 · 0000',
        '101 (p) · 3111 (p)',
      ],
      [
        'privat versichert ohne Grund für Versicherungsfreiheit',
        person({ ...PKV, status: 'schulende', artLautVereinbarung: 'praktikum' }),
        praktikum({
          agPraktikumArt: 'pflichtVorNach',
          agMonatsentgelt: '900.00',
          agPraktikumBis: '2026-04-11',
        }),
        '105 · 1111 (p)',
        '105 · 3111 (p)',
      ],
      [
        'zehn Wochen',
        person({ status: 'schulende', artLautVereinbarung: 'praktikum' }),
        praktikum({
          agPraktikumArt: 'pflichtVorNach',
          agMonatsentgelt: '900.00',
          agPraktikumBis: '2026-05-09',
        }),
        '105 · 1111',
        '105 · 1111',
      ],
    ],
  'Noch „Schüler“, aber Ausbildung, duales Studium oder Dienst: av-pflichtig (§ 25 SGB III)': [
    ...(
      [
        ['ausbildung', '102'],
        ['dualesStudium', '102'],
        ['freiwilligendienst', '123'],
      ] as const
    ).map(([agBeschaeftigungsart, group]): Row => [
      agBeschaeftigungsart,
      pupil(),
      training({ agBeschaeftigungsart, agMonatsentgelt: '1100.00' }),
      `${group} · 1101`,
      `${group} · 1111 (p)`,
    ]),
    [
      'vorgeschriebenes Vorpraktikum: nur prüfen',
      pupil(),
      praktikum({ agPraktikumArt: 'pflichtVorNach', agMonatsentgelt: '900.00' }),
      '105 · 1101',
      '105 (p) · 1101 (p)',
    ],
    [
      'neben der Schule, unverändert',
      pupil(),
      employer({ agMonatsentgelt: '800.00' }),
      '101 · 1101',
      '101 · 1101',
    ],
  ],
  'Minijob nach der Regelaltersgrenze, frühere Versicherung unbekannt': [
    [
      'Minijob',
      person({
        geburtsdatum: '1958-01-01',
        status: 'haushalt',
        rvNieVersichert: 'unbekannt',
        artLautVereinbarung: 'minijob',
        rvBefreiungWunsch: 'nein',
      }),
      minijob(),
      '109 · 6100',
      '109 · 6100 (p)',
    ],
    [
      'Befreiung gewünscht: 5 gilt in jedem Fall',
      person({
        geburtsdatum: '1958-01-01',
        status: 'haushalt',
        rvNieVersichert: 'unbekannt',
        artLautVereinbarung: 'minijob',
        rvBefreiungWunsch: 'ja',
      }),
      minijob(),
      '109 · 6500',
      '109 · 6500',
    ],
  ],
  'Freiwilligendienst neben Vollrente oder Pension: RV 3 steht nicht in Anlage 16': [
    [
      'Pension mit Beihilfe',
      person({
        status: 'ruhestand',
        bezugPension: true,
        pensionArt: 'alter',
        beamtBeihilfe: true,
        rvVerzicht: 'nein',
      }),
      employer({ agBeschaeftigungsart: 'freiwilligendienst', agMonatsentgelt: '500.00' }),
      '123 · 0310',
      '123 · 0310 (p)',
    ],
    [
      'Altersvollrente',
      person({ ...full, geburtsdatum: '1958-01-01', rvVerzicht: 'nein' }),
      employer({ agBeschaeftigungsart: 'freiwilligendienst', agMonatsentgelt: '500.00' }),
      '123 · 3321 (p)',
      '123 · 3321 (p)',
    ],
  ],
  'Ausbildung nach der Regelaltersgrenze: RV 3 und AV 2 stehen nicht in Anlage 16': [
    [
      'Altersvollrente',
      person({ ...full, geburtsdatum: '1958-01-01', rvVerzicht: 'nein' }),
      training({ agMonatsentgelt: '1000.00' }),
      '102 · 3321 (p)',
      '102 · 3321 (p)',
    ],
  ],
  'Arbeitgeber sagt „über der JAEG“, die Rechnung liegt darunter': [
    [
      '6.400 €, Firmenzahler',
      person(),
      employer({ agMonatsentgelt: '6400.00', agUeberJaeg: true, agFirmenzahler: 'firmenzahler' }),
      '101 · 1111',
      '101 · 1111 (p)',
    ],
    [
      '6.500 €, Firmenzahler: einig',
      person(),
      employer({ agMonatsentgelt: '6500.00', agUeberJaeg: true, agFirmenzahler: 'firmenzahler' }),
      '101 · 9111',
      '101 · 9111',
    ],
  ],
  'Rente aus dem Ausland': [
    ...(
      [
        ['altersvoll', '101 · 3111 (p)'],
        ['emVoll', '101 · 3101 (p)'],
        ['andere', '101 · 1111'],
        ['unbekannt', '101 · 1111 (p)'],
      ] as const
    ).map(
      ([auslandsrenteArt, now]) =>
        [
          auslandsrenteArt,
          person({
            geburtsdatum: '1963-01-01',
            status: 'ruhestand',
            bezugRente: true,
            rentenart: 'ausland',
            auslandsrenteArt,
          }),
          employer(),
          '101 · 1111',
          now,
        ] satisfies Row,
    ),
  ],
  '26-Wochen-Regel der Werkstudenten (Rundschreiben Tz. A 1.2.4 d)': [
    [
      '181 Tage davor, 97 Tage in den Ferien, Vollzeit',
      over20('2025-11-01', '2026-04-30'),
      holidays(),
      '106 · 0100 (p)',
      '101 (p) · 1111 (p)',
    ],
    [
      'nur 31 Tage davor',
      over20('2025-12-01', '2025-12-31'),
      holidays(),
      '106 · 0100 (p)',
      '106 · 0100',
    ],
    ['Ferien ohne frühere Zeiten, unverändert', student(), holidays(), '106 · 0100', '106 · 0100'],
  ],
  'Pension wegen Alters neben einer vorgezogenen Altersvollrente (§ 5 Abs. 4 S. 1 Nr. 2 SGB VI)': [
    ['versicherungspflichtige Stelle', earlyPension(), employer(), '119 · 0310', '119 · 0310'],
    ['Minijob', earlyPension(), minijob(), '109 · 0500', '109 · 0500'],
    [
      'Beratung zum Verzicht gewünscht',
      earlyPension({ rvVerzicht: 'beratung' }),
      employer(),
      '119 (p) · 0310 (p)',
      '119 (p) · 0310 (p)',
    ],
    ['mit Verzicht', earlyPension({ rvVerzicht: 'ja' }), employer(), '120 · 0110', '120 · 0110'],
    [
      'Regelaltersgrenze laut Angabe noch nicht erreicht: kein Zweifel daraus',
      earlyPension({ geburtsdatum: '1961-05-17', ragErreicht: 'nein' }),
      minijob(),
      '109 · 0500',
      '109 · 0500',
    ],
    [
      'für das Versorgungswerk befreit',
      earlyPension({ versorgungswerk: 'befreit' }),
      employer(),
      '119 · 0010',
      '119 · 0310',
    ],
  ],
  'Orientierungspraktikum im Studium, nicht mehr kurzfristig: Werkstudentenregel': [
    [
      'Zeitgrenze durch eine frühere Aushilfe überschritten',
      student({
        artLautVereinbarung: 'praktikum',
        vorbeschJahr: true,
        vorbeschaeftigungen: [
          {
            rowId: 'r1',
            vbArbeitgeber: 'Betrieb',
            vbVon: '2026-02-01',
            vbBis: '2026-04-15',
            vbArt: 'kurzfristig',
            vbArbeitstage: '50',
            vbEntgeltMonat: '1200.00',
          },
        ],
      }),
      orientation({ agBeschaeftigungsbeginn: '2026-07-01', agPraktikumBis: '2026-09-25' }),
      '110 · 0000',
      '106 (p) · 0100',
    ],
    ['zehn Monate', student(), orientation(), '101 · 1111', '106 (p) · 0100'],
    [
      'Teilzeitstudium',
      student({ studienArt: 'teilzeit' }),
      orientation(),
      '101 · 1111',
      '106 (p) · 0100 (p)',
    ],
    [
      'für das Versorgungswerk befreit',
      student({ versorgungswerk: 'befreit' }),
      orientation(),
      '101 · 1011',
      '190 (p) · 0000',
    ],
    [
      '30 Stunden in der Vorlesungszeit',
      student(),
      orientation({ agVorlesungszeitStunden: '30.00', agRandzeiten: false }),
      '101 · 1111',
      '101 · 1111',
    ],
    ['ohne Studium', person(), orientation(), '101 · 1111', '101 · 1111'],
  ],
  'Kein Krankengeld: ermäßigter Beitrag auch, wenn die Versicherungspflicht zu prüfen ist': [
    [
      'Altersvollrente, privat, zuletzt gesetzlich',
      pensioner({ krankenversicherung: 'privat', gkvLetzte5Jahre: 'ja' }),
      employer(),
      '119 · 1321 (p)',
      '119 · 3321 (p)',
    ],
    [
      'Altersvollrente, nicht versichert',
      pensioner({ krankenversicherung: 'keine' }),
      employer(),
      '119 · 1321 (p)',
      '119 · 3321 (p)',
    ],
    [
      'Altersvollrente, Änderung über die JAEG',
      pensioner(),
      raise({ agFirmenzahler: 'unbekannt' }),
      '119 · 9321 (p)',
      '119 · 3321 (p)',
    ],
    [
      'Altersvollrente, privat, weiterer Minijob neben der Hauptbeschäftigung',
      pensioner({
        krankenversicherung: 'privat',
        gkvLetzte5Jahre: 'ja',
        ...mainJob('3000.00'),
      }),
      minijob(),
      '101 (p) · 1301 (p)',
      '119 (p) · 3301 (p)',
    ],
    [
      'Altersvollrente, gesetzlich, weiterer Minijob hebt über die JAEG',
      pensioner(mainJob('6400.00')),
      minijob(),
      '101 (p) · 1301 (p)',
      '119 (p) · 3301 (p)',
    ],
    [
      'Rente wegen voller Erwerbsminderung, nicht versichert',
      person({
        status: 'ruhestand',
        bezugRente: true,
        rentenart: 'emVoll',
        krankenversicherung: 'keine',
      }),
      employer(),
      '101 · 1101 (p)',
      '101 · 3101 (p)',
    ],
    [
      'Pension wegen Dienstunfähigkeit ohne Beihilfe, privat',
      person({
        status: 'ruhestand',
        bezugPension: true,
        pensionArt: 'dienstunfaehigkeit',
        beamtBeihilfe: false,
        krankenversicherung: 'privat',
        gkvLetzte5Jahre: 'ja',
      }),
      employer(),
      '101 · 1111 (p)',
      '101 · 3111 (p)',
    ],
    [
      'ohne Rente, privat: allgemeiner Beitrag',
      person({ krankenversicherung: 'privat', gkvLetzte5Jahre: 'ja' }),
      employer(),
      '101 · 1111 (p)',
      '101 · 1111 (p)',
    ],
  ],
  'kein Minijob neben Altersvollrente oder Versorgung: 119 oder 120, nicht 101 (DEÜV Anlage 2)': [
    [
      'nach der Regelaltersgrenze, Minijob mit 700 €',
      pensioner(),
      minijob({ agMonatsentgelt: '700.00' }),
      '101 (p) · 3321 (p)',
      '119 (p) · 3321',
    ],
    [
      'mit einem anderen Minijob über der Grenze',
      pensioner(otherMinijob()),
      minijob({ agMonatsentgelt: '400.00' }),
      '101 (p) · 3321 (p)',
      '119 (p) · 3321',
    ],
    [
      'versicherungspflichtig gewählt, mit einem Minijob zusammengerechnet',
      pensioner(otherMinijob()),
      employer({ agMonatsentgelt: '400.00' }),
      '101 (p) · 3321 (p)',
      '119 (p) · 3321',
    ],
    [
      'mit Verzicht auf die Rentenversicherungsfreiheit',
      pensioner({ rvVerzicht: 'ja' }),
      minijob({ agMonatsentgelt: '700.00' }),
      '101 (p) · 3121 (p)',
      '120 (p) · 3121',
    ],
    [
      'vor der Regelaltersgrenze',
      pensioner({ geburtsdatum: '1962-06-10' }),
      minijob({ agMonatsentgelt: '700.00' }),
      '101 (p) · 3111',
      '120 (p) · 3111',
    ],
    [
      'vor der Regelaltersgrenze, versicherungspflichtig gewählt, zusammengerechnet',
      pensioner({ geburtsdatum: '1962-06-10', ...otherMinijob() }),
      employer({ agMonatsentgelt: '400.00' }),
      '101 (p) · 3111',
      '120 (p) · 3111',
    ],
    [
      'vor der Regelaltersgrenze, für das Versorgungswerk befreit: weiter 101',
      pensioner({ geburtsdatum: '1962-06-10', versorgungswerk: 'befreit' }),
      minijob({ agMonatsentgelt: '700.00' }),
      '101 (p) · 3011',
      '101 (p) · 3011',
    ],
    [
      'Pension wegen Alters mit Beihilfe',
      earlyPension({ bezugRente: false, geburtsdatum: '1957-05-17' }),
      minijob({ agMonatsentgelt: '700.00' }),
      '101 (p) · 0320 (p)',
      '119 (p) · 0320',
    ],
    ['bis zur Grenze bleibt es beim Minijob', pensioner(), minijob(), '109 · 6500', '109 · 6500'],
    [
      'klar darüber, mit einem Minijob daneben: ohne Prüfung',
      pensioner(otherMinijob()),
      employer({ agMonatsentgelt: '1200.00' }),
      '119 · 3321 (p)',
      '119 · 3321',
    ],
    [
      'ohne Rente: weiter 101',
      person(),
      minijob({ agMonatsentgelt: '700.00' }),
      '101 (p) · 1111',
      '101 (p) · 1111',
    ],
  ],
  'Arbeitslosengeld macht nur unter 15 Wochenstunden frei (§ 27 Abs. 5, § 138 Abs. 3 SGB III)': [
    ['14,99 Stunden', unemployed(), partTime('14.99'), '101 · 1101 (p)', '101 · 1101 (p)'],
    ['15 Stunden', unemployed(), partTime('15.00'), '101 · 1101 (p)', '101 · 1111 (p)'],
    [
      'Vollzeit mit 40 Stunden',
      unemployed(),
      employer({ agArbeitszeitform: 'vollzeit', agWochenstunden: '40.00' }),
      '101 · 1101 (p)',
      '101 · 1111 (p)',
    ],
    [
      '10 Stunden, 5 in einer anderen Beschäftigung',
      unemployed(otherMinijob('5.00')),
      partTime('10.00'),
      '101 · 1101 (p)',
      '101 · 1111 (p)',
    ],
    [
      '10 Stunden, die einer anderen Beschäftigung fehlen',
      unemployed(otherMinijob()),
      partTime('10.00'),
      '101 · 1101 (p)',
      '101 · 1101 (p)',
    ],
    [
      'Ausbildung in Vollzeit, Stunden unbekannt',
      unemployed(),
      training({ agArbeitszeitmodell: 'anderes', agWochenstunden: null }),
      '102 · 1101 (p)',
      '102 · 1111 (p)',
    ],
    [
      'Teilzeit, Stunden unbekannt',
      unemployed(),
      employer({ agArbeitszeitmodell: 'anderes', agWochenstunden: null }),
      '101 · 1101 (p)',
      '101 · 1101 (p)',
    ],
  ],
  'zurzeit nicht versichert: Pflegeversicherung wie Krankenversicherung (§ 20 Abs. 1 SGB XI)': [
    [
      'hauptberuflich selbständig',
      person({ ...selfEmployed, krankenversicherung: 'keine' }),
      employer(),
      '101 · 1111 (p)',
      '101 · 0110 (p)',
    ],
    [
      'hauptberuflich selbständig mit Altersvollrente',
      pensioner({ ...selfEmployed, krankenversicherung: 'keine' }),
      employer(),
      '119 · 1321 (p)',
      '119 · 0320 (p)',
    ],
    [
      'Beamter mit Beihilfe',
      person({ status: 'beamter', beamtBeihilfe: true, krankenversicherung: 'keine' }),
      employer(),
      '101 · 0111 (p)',
      '101 · 0110 (p)',
    ],
    [
      'über der Jahresarbeitsentgeltgrenze',
      person({ krankenversicherung: 'keine' }),
      employer({ agMonatsentgelt: '7000.00', agUeberJaeg: true }),
      '101 · 0111 (p)',
      '101 · 0110 (p)',
    ],
    [
      'nebenbei selbständig: weiter versicherungspflichtig',
      person({ status: 'selbstaendig', selbstHauptberuf: false, krankenversicherung: 'keine' }),
      employer(),
      '101 · 1111 (p)',
      '101 · 1111 (p)',
    ],
  ],
  'eine Altersrente zählt auch, wenn die Werkstudentenregel nicht gilt (DEÜV Anlage 2)': [
    [
      'Vollrente vor der Regelaltersgrenze, Werkstudent mit 30 Stunden',
      student({ ...early, geburtsdatum: '1963-05-05' }),
      werkstudent({ agVorlesungszeitStunden: '30.00', agRandzeiten: false }),
      '101 · 3111',
      '120 · 3111',
    ],
    [
      'Vollrente vor der Regelaltersgrenze, freiwilliges Praktikum mit 30 Stunden',
      student({ ...early, geburtsdatum: '1963-05-05' }),
      praktikum({ agVorlesungszeitStunden: '30.00', agRandzeiten: false }),
      '101 · 3111',
      '120 · 3111',
    ],
    [
      'Vollrente nach der Regelaltersgrenze, Werkstudent mit 30 Stunden',
      student({ ...early, geburtsdatum: '1955-05-05', rvVerzicht: 'nein' }),
      werkstudent({ agVorlesungszeitStunden: '30.00', agRandzeiten: false }),
      '101 · 3321 (p)',
      '119 · 3321',
    ],
    [
      'Altersrente des Versorgungswerks, Promotion',
      student({ ...workPension, studienArt: 'promotion' }),
      werkstudent({ agMonatsentgelt: '3000.00' }),
      '106 · 0300',
      '119 · 3321',
    ],
    [
      'Altersrente des Versorgungswerks, Urlaubssemester, Verzicht',
      student({ ...workPension, urlaubssemester: true, rvVerzicht: 'ja' }),
      werkstudent({ agMonatsentgelt: '3000.00' }),
      '106 · 0100',
      '120 · 3121',
    ],
    [
      'mehr als 25 Fachsemester: weiter zu prüfen',
      student({ ...workPension, fachsemester: '30' }),
      werkstudent({ agMonatsentgelt: '3000.00' }),
      '101 (p) · 3321 (p)',
      '119 (p) · 3321 (p)',
    ],
    [
      'Vollrente vor der Regelaltersgrenze, duales Studium: weiter zu prüfen',
      student({ ...early, geburtsdatum: '1963-05-05', studienArt: 'dual' }),
      werkstudent(),
      '106 · 0100',
      '120 (p) · 3111 (p)',
    ],
    [
      'mehr als 26 Wochen über 20 Stunden: weiter zu prüfen',
      { ...over20('2025-07-15', '2026-02-28'), ...early, geburtsdatum: '1963-05-05' },
      holidays(),
      '106 · 0100 (p)',
      '120 (p) · 3111 (p)',
    ],
    [
      'als versicherungspflichtig vorgesehen, Stunden unbekannt: weiter zu prüfen',
      student({ ...early, geburtsdatum: '1963-05-05' }),
      employer({ agArbeitszeitmodell: 'anderes', agWochenstunden: null }),
      '120 · 3111',
      '120 (p) · 3111 (p)',
    ],
    [
      'die Werkstudentenregel gilt: weiter 106',
      student({ ...workPension }),
      werkstudent(),
      '106 · 0300',
      '106 · 0300',
    ],
  ],
  'die Ausbildungsvergütung am Beginn oder Änderungstag zählt, nicht die erste Zeile': [
    [
      'Änderung ins zweite Jahr mit 900 €',
      person(),
      training({
        ...SECOND_YEAR,
        ...allowances(['300.00', '2025-08-01'], ['900.00', '2026-08-01']),
      }),
      '121 · 1111',
      '102 · 1111',
    ],
    [
      'erstes Jahr ohne Vergütung, jetzt 900 €',
      person(),
      training({ ...SECOND_YEAR, ...allowances(['0.00', '2025-08-01'], ['900.00', '2026-08-01']) }),
      '102 · 0110',
      '102 · 1111',
    ],
    [
      'dasselbe im dualen Studium',
      person(),
      training({
        ...SECOND_YEAR,
        ...allowances(['0.00', '2025-08-01'], ['900.00', '2026-08-01']),
        agBeschaeftigungsart: 'dualesStudium',
      }),
      '102 · 0110',
      '102 · 1111',
    ],
    [
      'das spätere Jahr steht zuerst',
      person(),
      training(allowances(['900.00', '2027-03-01'], ['300.00', '2026-03-01'])),
      '102 · 1111',
      '121 · 1111',
    ],
    [
      'alle Zeilen gelten erst nach dem Beginn: die früheste',
      person(),
      training(allowances(['900.00', '2027-04-01'], ['300.00', '2026-04-01'])),
      '102 · 1111',
      '121 · 1111',
    ],
  ],
  'Minijob im freiwilligen Praktikum ohne KV- und RV-Beitrag: 190 (Geringfügigkeits-Richtlinien D 1)':
    [
      [
        'privat versichert, Befreiung gewünscht',
        intern({ rvBefreiungWunsch: 'ja' }),
        smallInternship(),
        '109 · 0100',
        '190 (p) · 0000',
      ],
      [
        'anderweitig versichert, Teilzeitstudium',
        intern({
          krankenversicherung: 'anderweitig',
          studienArt: 'teilzeit',
          rvBefreiungWunsch: 'ja',
        }),
        smallInternship(),
        '109 · 0100',
        '190 (p) · 0000 (p)',
      ],
      [
        'keine Befreiung: weiter 109',
        intern({ rvBefreiungWunsch: 'nein' }),
        smallInternship(),
        '109 · 0100',
        '109 · 0100',
      ],
      [
        'Antrag erst im Folgemonat eingegangen: bis dahin 109',
        intern({ rvBefreiungWunsch: 'ja' }),
        smallInternship({ agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-04-02' }),
        '109 · 0100',
        '109 · 0100 (p)',
      ],
      [
        'ein anderer laufender Minijob ist befreit',
        intern({ rvBefreiungWunsch: 'nein', ...runningMinijob('ja') }),
        smallInternship({ agMonatsentgelt: '200.00' }),
        '109 · 0100',
        '190 (p) · 0000',
      ],
      [
        'schon befreit, aber kein anderer Minijob: weiter 109',
        intern({ rvBefreiungWunsch: 'schonBefreit' }),
        smallInternship(),
        '109 · 0100',
        '109 · 0100 (p)',
      ],
      [
        'Vollrente nach der Regelaltersgrenze',
        intern({ ...early, geburtsdatum: '1955-05-05', rvVerzicht: 'nein' }),
        smallInternship(),
        '109 · 0300',
        '190 (p) · 0000',
      ],
      [
        'Vollrente vor der Regelaltersgrenze: weiter 109',
        intern({ ...early, geburtsdatum: '1963-05-05', rvBefreiungWunsch: 'nein' }),
        smallInternship(),
        '109 · 0100',
        '109 · 0100',
      ],
      [
        'gesetzlich versichert: weiter 109',
        intern({ krankenversicherung: 'gesetzlich', rvBefreiungWunsch: 'ja' }),
        smallInternship(),
        '109 · 6100',
        '109 · 6000',
      ],
    ],
  // Fixed to at most three months the job may be short-term (110), so 101 is to be checked.
  'weniger als zehn Wochen: KV 3 auch für bisher nicht gesetzlich Versicherte (§ 44 Abs. 2, § 243 SGB V)':
    [
      ...['keine', 'anderweitig', 'privat'].map((krankenversicherung): Row => [
        krankenversicherung,
        person({ krankenversicherung }),
        employer({ agMonatsentgelt: '2000.00', agBefristet: true, agBefristetBis: '2026-05-08' }),
        '101 · 1111 (p)',
        '101 (p) · 3111 (p)',
      ]),
      [
        'arbeitslos und nicht versichert, kurzfristig vorgesehen',
        person({ status: 'arbeitslos', krankenversicherung: 'keine' }),
        shortTerm({
          agMonatsentgelt: '2000.00',
          agKurzfristigBis: '2026-04-25',
          agKurzfristigArbeitstage: '40',
          agBefristetBis: '2026-04-25',
        }),
        '101 (p) · 1111 (p)',
        '101 (p) · 3111 (p)',
      ],
      [
        'genau zehn Wochen',
        person({ krankenversicherung: 'keine' }),
        employer({ agMonatsentgelt: '2000.00', agBefristet: true, agBefristetBis: '2026-05-09' }),
        '101 · 1111 (p)',
        '101 (p) · 1111 (p)',
      ],
      [
        'neben einer Hauptbeschäftigung',
        person({
          krankenversicherung: 'keine',
          weitereBeschaeftigung: true,
          weitereJobs: [
            {
              rowId: 'r1',
              jobArbeitgeber: 'Betrieb',
              jobArt: 'svpflichtig',
              jobSeit: '2025-01-01',
              jobEntgeltMonat: '1000.00',
            },
          ],
        }),
        employer({ agMonatsentgelt: '2000.00', agBefristet: true, agBefristetBis: '2026-05-08' }),
        '101 · 1111 (p)',
        '101 (p) · 1111 (p)',
      ],
      [
        'hauptberuflich selbständig: weiter 0',
        person({ ...selfEmployed, krankenversicherung: 'keine' }),
        employer({ agMonatsentgelt: '2000.00', agBefristet: true, agBefristetBis: '2026-05-08' }),
        '101 · 1111 (p)',
        '101 (p) · 0110 (p)',
      ],
    ],
};

function pensioner(more: Answers = {}): Answers {
  return person({ ...full, geburtsdatum: '1957-05-17', rvVerzicht: 'nein', ...more });
}
/** A retired civil servant with Beihilfe who also draws a statutory old-age pension early. */
function earlyPension(more: Answers = {}): Answers {
  return pensioner({
    geburtsdatum: '1962-05-17',
    bezugPension: true,
    pensionArt: 'alter',
    beamtBeihilfe: true,
    krankenversicherung: 'privat',
    ...more,
  });
}
/** Another Minijob of 400 €, with its weekly hours where they are known. */
function otherMinijob(jobStundenWoche?: string): Answers {
  return {
    weitereBeschaeftigung: true,
    weitereJobs: [
      {
        rowId: 'r1',
        jobArbeitgeber: 'Laden',
        jobArt: 'minijob',
        jobSeit: '2025-02-01',
        jobEntgeltMonat: '400.00',
        ...(jobStundenWoche === undefined ? {} : { jobStundenWoche }),
      },
    ],
  };
}
function unemployed(more: Answers = {}): Answers {
  return person({ status: 'arbeitslos', leistungArbeitslos: 'arbeitslosengeld', ...more });
}
function partTime(agWochenstunden: string): Answers {
  return employer({ agMonatsentgelt: '1000.00', agWochenstunden });
}
/** A main job and, next to it, the Minijob that stays free: the one assessed is a further one. */
function mainJob(jobEntgeltMonat: string): Answers {
  return {
    weitereBeschaeftigung: true,
    weitereJobs: [
      {
        rowId: 'r1',
        jobArbeitgeber: 'Betrieb',
        jobArt: 'svpflichtig',
        jobSeit: '2025-01-01',
        jobEntgeltMonat,
      },
      {
        rowId: 'r2',
        jobArbeitgeber: 'Laden',
        jobArt: 'minijob',
        jobSeit: '2025-02-01',
        jobEntgeltMonat: '300.00',
      },
    ],
  };
}
function allowances(...rows: [string, string][]): Answers {
  return {
    agEntgeltArt: 'ausbildungsverguetung',
    agAusbildungsverguetung: rows.map(([avBetrag, avGueltigAb], i) => ({
      rowId: `r${String(i + 1)}`,
      avJahr: String(i + 1),
      avBetrag,
      avGueltigAb,
    })),
  };
}
/** A privately insured student in a voluntary internship at the pay of a Minijob. */
function intern(more: Answers): Answers {
  return student({ artLautVereinbarung: 'praktikum', krankenversicherung: 'privat', ...more });
}
function smallInternship(more: Answers = {}): Answers {
  return praktikum({ agMonatsentgelt: '500.00', agVorlesungszeitStunden: '15.00', ...more });
}
function runningMinijob(jobRvBefreit: string): Answers {
  return {
    weitereBeschaeftigung: true,
    weitereJobs: [
      {
        rowId: 'r1',
        jobArbeitgeber: 'Laden',
        jobArt: 'minijob',
        jobSeit: '2025-02-01',
        jobEntgeltMonat: '200.00',
        jobRvBefreit,
      },
    ],
  };
}
function orientation(more: Answers = {}): Answers {
  return praktikum({ agPraktikumArt: 'orientierung', ...more });
}

/** Another job subject to insurance, already running. */
function secondJob(jobEntgeltMonat: string): Answers {
  return {
    weitereBeschaeftigung: true,
    weitereJobs: [
      {
        rowId: 'r1',
        jobArbeitgeber: 'Betrieb',
        jobArt: 'svpflichtig',
        jobSeit: '2025-01-01',
        jobEntgeltMonat,
      },
    ],
  };
}
function pupil(): Answers {
  return person({ geburtsdatum: '2008-05-05', status: 'schueler', schulart: 'allgemein' });
}
function raise(more: Answers): Answers {
  return employer({
    agAnlass: 'aenderung',
    agBeschaeftigungsbeginn: '2026-07-01',
    agMonatsentgelt: '7000.00',
    agUeberJaeg: true,
    ...more,
  });
}
function over20(von: string, bis: string): Answers {
  return student({
    ueber20hJahr: true,
    ueber20hZeiten: [
      {
        rowId: 'r1',
        ueber20hVon: von,
        ueber20hBis: bis,
        ueber20hStunden: '25',
        ueber20hFerien: false,
      },
    ],
  });
}
function holidays(): Answers {
  return werkstudent({
    agNurSemesterferien: true,
    agVorlesungszeitStunden: null,
    agBeschaeftigungsbeginn: '2026-07-10',
    agBefristet: true,
    agBefristetBis: '2026-10-14',
    agMonatsentgelt: '2800.00',
    agArbeitszeitform: 'vollzeit',
    agWochenstunden: '38.00',
  });
}

describe.each(Object.entries(CASES))('%s', (_title, rows) => {
  it.each(rows)('%s', (_name, p, a, was, now) => {
    // The case stands as described: only the question of 1.4.0 is unknown to 1.3.0.
    const known = Object.fromEntries(Object.entries(p).filter(([id]) => id !== 'auslandsrenteArt'));
    expect(proposals(known, a, before), '1.3.0').toBe(was);
    expect(proposals(p, a), '1.4.0').toBe(now);
  });

  it('proposes only combinations DEÜV Anlage 16 allows', () => {
    for (const [name, p, a] of rows) {
      const r = assess(p, a, form);
      const allowed = ANLAGE_16[r.pgr?.value ?? ''];
      // The annex knows neither RV 3 (§ 172 SGB VI) nor AV 2 (§ 346 SGB III) for these groups; the
      // proposal follows the law and asks for a check, never silently.
      if (/^(102|123)$/.test(r.pgr?.value ?? '') && /^.3/.test(r.bgr?.value ?? '')) {
        expect(r.bgr?.check, name).toBe(true);
        continue;
      }
      [...(r.bgr?.value ?? '')].forEach((digit, i) => {
        expect(allowed?.[i], `${name}: ${r.pgr?.value ?? ''} · ${r.bgr?.value ?? ''}`).toContain(
          digit,
        );
      });
    }
  });
});

describe('Übergangsbereich', () => {
  const uebergang = (p: Answers, a: Answers, of = form) => shownValue(assess(p, a, of).uebergang);
  const befreit = { versorgungswerk: 'befreit' };

  it('is none for a student with the Werkstudentenregel and an exemption', () => {
    const job = employer({ agMonatsentgelt: '1200.00' });
    expect(uebergang(student(befreit), job, before)).toBe('1');
    expect(uebergang(student(befreit), job)).toBe('0');
    expect(uebergang(student(), job)).toBe('1');
  });

  it('is one for an exempt student whom the Werkstudentenregel does not cover', () => {
    const p = student({ ...befreit, urlaubssemester: true });
    expect(uebergang(p, werkstudent(), before)).toBe('0');
    expect(uebergang(p, werkstudent())).toBe('1');
  });
});

describe('the JAEG reached by one job or only by several', () => {
  /** Pay here and in the other job; privately insured, 31.12.2026 as given. */
  const run = (fn: string, own: string, other: string, on: string, y2026 = 'unbekannt') =>
    HINT_TESTS[fn]?.run([
      own,
      null,
      [other],
      [],
      [],
      'nein',
      on,
      ['svpflichtig'],
      ['2025-01-01'],
      'keine',
      [],
      [],
      y2026,
    ]);
  const both = (own: string, other: string, on = '2027-01-01', y2026?: string) =>
    ['einzelnUeber', 'nurZusammenUeber'].map(
      (fn) => run(`${fn}MassgeblicherJahresarbeitsentgeltgrenze`, own, other, on, y2026)?.holds,
    );

  it('never holds both ways, and neither below the limit', () => {
    expect(both('3000.00', '3000.00')).toEqual([false, false]);
    expect(both('5000.00', '3000.00')).toEqual([false, true]);
    expect(both('7100.00', '3000.00')).toEqual([true, false]);
    expect(both('3000.00', '7100.00')).toEqual([true, false]);
  });

  it('leaves one job between the limit of § 6 Abs. 8 SGB V and the general one open', () => {
    // 6.800 € a month: 81.600 € a year, between 80.550 € and 84.150 € (2027).
    expect(both('6800.00', '1000.00')).toEqual([true, false]);
    const open = run(
      'einzelnUeberMassgeblicherJahresarbeitsentgeltgrenze',
      '6800.00',
      '1000.00',
      '2027-01-01',
    );
    expect(open?.uncertain).toBe(true);
    expect(open?.detail.join(' ')).toContain('§ 6 Abs. 8 SGB V');
    expect(both('6800.00', '1000.00', '2027-01-01', 'nein')).toEqual([false, true]);
    expect(both('6800.00', '1000.00', '2027-01-01', 'ja')).toEqual([true, false]);
  });

  it('asks for a check in a year without Rechengrößen', () => {
    expect(both('5000.00', '3000.00', '2031-01-01')).toEqual([true, false]);
  });
});

describe('Kolleg und Abendschule', () => {
  // Up to 1.3.0 one answer for both, 101 · 1111 (audit 2026-12-24; docs/rechtliches.md § 12).
  it.each([
    ['allgemein', '101 · 1101'],
    ['kolleg', '101 · 1101 (p)'],
    ['abendschule', '101 · 1111'],
    // A Fachschule may be a case of the Werkstudentenregel (svRegeln140Randfaelle.test.ts).
    ['beruflich', '101 (p) · 1111 (p)'],
  ])('%s: %s', (schulart, expected) => {
    const pupil = person({ geburtsdatum: '2004-05-05', status: 'schueler', schulart });
    expect(proposals(pupil, employer({ agMonatsentgelt: '800.00' }))).toBe(expected);
  });
});

describe('Pflichtpraktikum während des Studiums', () => {
  const pflicht = praktikum({ agPraktikumArt: 'pflichtStudium', agMonatsentgelt: '900.00' });
  const intern = (more: Answers) => person({ artLautVereinbarung: 'praktikum', ...more });

  it.each(['studienbewerber', 'schulende', 'arbeitnehmer', 'arbeitslos'])(
    'asks for a check of someone who names no studies (%s)',
    (status) => {
      expect(proposals(intern({ status }), pflicht, before)).toBe('190 · 0000');
      expect(proposals(intern({ status }), pflicht)).toBe('190 (p) · 0000 (p)');
      expect(assess(intern({ status }), pflicht, form).pgr?.reason).toContain('105');
    },
  );

  it('is 190 without a doubt for a student', () => {
    expect(proposals(student({ artLautVereinbarung: 'praktikum' }), pflicht)).toBe('190 · 0000');
  });
});

describe('Pension wegen Alters neben einer vorgezogenen Altersvollrente', () => {
  it.each(['beantragt', 'offen'])('is free without a doubt, Versorgungswerk „%s“', (state) => {
    // 1.3.0 does not know these answers.
    expect(proposals(earlyPension({ versorgungswerk: state }), employer())).toBe('119 · 0310');
  });
});

describe('check hints of 1.4.0', () => {
  it('doubts the Werkstudentenregel for a dual study and in a voluntary internship', () => {
    expect(hints(student({ studienArt: 'dual' }), werkstudent(), before)).not.toContain(
      'werkstudentFraglich',
    );
    expect(hints(student({ studienArt: 'dual' }), werkstudent())).toContain('werkstudentFraglich');
    expect(hints(student({ urlaubssemester: true }), praktikum())).toContain('werkstudentFraglich');
    expect(hints(student(), werkstudent())).not.toContain('werkstudentFraglich');
  });

  it('names an employer’s „über der JAEG“ that the calculation does not confirm', () => {
    const says = (agMonatsentgelt: string, agUeberJaeg = true) =>
      hints(person(), employer({ agMonatsentgelt, agUeberJaeg, agFirmenzahler: 'firmenzahler' }));
    expect(says('6400.00')).toContain('jaegNurAngegeben');
    expect(says('6500.00')).not.toContain('jaegNurAngegeben');
    expect(says('6400.00', false)).not.toContain('jaegNurAngegeben');
  });

  it('names the end of the year for a raise above the JAEG', () => {
    expect(hints(person(), raise({ agFirmenzahler: 'unbekannt' }))).toContain('jaegAenderung');
    expect(hints(person(), raise({ agFirmenzahler: 'firmenzahler' }))).not.toContain(
      'jaegAenderung',
    );
    expect(hints(person(), raise({ agAnlass: 'neueinstellung' }))).not.toContain('jaegAenderung');
  });

  it('names a pupil’s status next to a training, a service or full-time work', () => {
    expect(hints(pupil(), training())).toContain('schuelerNebenVollzeit');
    expect(hints(pupil(), employer({ agArbeitszeitform: 'vollzeit' }))).toContain(
      'schuelerNebenVollzeit',
    );
    expect(hints(pupil(), praktikum({ agPraktikumArt: 'pflichtVorNach' }))).toContain(
      'schuelerNebenVollzeit',
    );
    expect(hints(pupil(), employer())).not.toContain('schuelerNebenVollzeit');
    expect(hints({ ...pupil(), schulart: 'abendschule' }, training())).not.toContain(
      'schuelerNebenVollzeit',
    );
    expect(hints(person(), training())).not.toContain('schuelerNebenVollzeit');
  });

  it('names the change of the reports after the month of the Regelaltersgrenze', () => {
    const start = (agBeschaeftigungsbeginn: string) =>
      hints(
        person({ ...full, geburtsdatum: '1960-03-15', ragErreicht: 'ja', rvVerzicht: 'nein' }),
        employer({ agBeschaeftigungsbeginn }),
      );
    expect(start('2026-07-20')).toContain('regelaltersgrenzeImMonat');
    expect(start('2026-08-01')).not.toContain('regelaltersgrenzeImMonat');
  });
});

describe('the question about a pension from abroad', () => {
  const asked = (answers: Answers) =>
    visibleFields(form.definition, 'person', answers as never).map((f) => f.id);

  it('comes only with a pension from abroad', () => {
    expect(asked({ bezugRente: true, rentenart: 'ausland' })).toContain('auslandsrenteArt');
    expect(asked({ bezugRente: true, rentenart: 'altersvoll' })).not.toContain('auslandsrenteArt');
    expect(asked({ bezugRente: false })).not.toContain('auslandsrenteArt');
  });
});

describe('mehrAls26WochenUeber20Stunden', () => {
  const run = (
    spans: [string, string, string | null][],
    start: string,
    end: string | null,
    own: [string | null, string | null] = ['vollzeit', null],
  ) =>
    HINT_TESTS.mehrAls26WochenUeber20Stunden?.run([
      spans.map(([von]) => von),
      spans.map(([, bis]) => bis),
      spans.map(([, , hours]) => hours),
      start,
      end,
      ...own,
    ]);
  const days = (outcome: ReturnType<typeof run>) =>
    Number(/Zusammen (\d+)/.exec(outcome?.detail[0] ?? '')?.[1]);

  it('counts example 3 of the Rundschreiben: 01.07.–30.09. and 01.03.–15.06.', () => {
    const outcome = run(
      [
        ['2025-11-01', '2025-12-31', '18'],
        ['2025-07-01', '2025-09-30', '25'],
      ],
      '2026-03-01',
      '2026-06-15',
      ['teilzeit', '25'],
    );
    expect(days(outcome)).toBe(92 + 107);
    expect(outcome).toMatchObject({ holds: true, uncertain: true });
  });

  it('holds from the 183rd day on, counts overlaps once and only the last year', () => {
    expect(run([['2026-01-01', '2026-06-30', '25']], '2026-07-01', '2026-07-01')?.holds).toBe(
      false,
    );
    expect(run([['2026-01-01', '2026-06-30', '25']], '2026-07-01', '2026-07-02')?.holds).toBe(true);
    const overlapping = run(
      [
        ['2026-01-01', '2026-03-31', '25'],
        ['2026-02-01', '2026-03-31', '30'],
      ],
      '2026-03-01',
      '2026-04-30',
    );
    expect(days(overlapping)).toBe(120);
    expect(days(run([['2025-01-01', '2025-07-31', '25']], '2026-07-31', '2026-07-31'))).toBe(1);
    expect(days(run([['2025-01-01', '2025-08-01', '25']], '2026-07-31', '2026-07-31'))).toBe(2);
  });

  it('says nothing without an end and does not hold for a job of at most 20 hours', () => {
    expect(run([], '2026-07-01', null)).toBeUndefined();
    const long: [string, string, string][] = [['2025-08-01', '2026-06-30', '25']];
    expect(run(long, '2026-07-01', '2026-07-31', ['teilzeit', null])?.holds).toBe(false);
    expect(run(long, '2026-07-01', '2026-07-31', ['vollzeit', '20'])?.holds).toBe(false);
  });
});

// Every official and published example that 1.0.0 is tested with stays right in 1.4.0.
const FIXTURES = fileURLToPath(new URL('../fixtures/sv-vorgaben/', import.meta.url));
interface Example {
  id: string;
  erwartet: Expected;
  person: Answers;
  arbeitgeber: Answers;
  nichtAbbildbar?: string;
}
const EXAMPLES = readdirSync(FIXTURES)
  .filter((name) => name.endsWith('.json'))
  .flatMap((name) => (readJson(join(FIXTURES, name)) as { faelle: Example[] }).faelle)
  .filter((c) => c.nichtAbbildbar === undefined);

describe('the examples of tests/fixtures/sv-vorgaben in 1.4.0', () => {
  it.each(EXAMPLES.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    // The start of the studies is no longer asked: nothing used it (audit 2026-12-25).
    const answers = Object.fromEntries(
      Object.entries(c.person).filter(([id]) => id !== 'studienbeginnGeplant'),
    );
    const app = actual(assess(answers, c.arbeitgeber, form));
    const expected = wanted(c.erwartet);
    expect({
      pgr: app.pgr,
      bgr: masked(app.bgr, expected.bgr ?? ''),
      ...(expected.uebergang === undefined ? {} : { uebergang: app.uebergang }),
    }).toEqual(expected);
  });
});
