// The kinds of employment the net "no answer goes under" plays: a complete, invented questionnaire
// each. Shorter cases on top of the persons and jobs of tests/support/svRegeln.ts.
import {
  allowance,
  employer,
  full,
  minijob,
  person,
  praktikum,
  shortTerm,
  student,
  training,
  vorruhestand,
  werkstudent,
} from './svRegeln';
import type { FieldValue } from '../../src/logic/model';
import type { Answers, Cast } from './nichtsGehtUnter';

/** What the rules of the social insurance do not ask about: names, address, account, tax. */
const PERSON: Answers = {
  familienname: 'Musterfrau',
  vorname: 'Erika',
  anlassPerson: 'neueinstellung',
  namensbestandteile: false,
  geburtsnameWieFamilienname: true,
  geborenInDeutschland: true,
  geburtsort: 'Musterstadt',
  geschlecht: 'weiblich',
  deutscheStaatsangehoerigkeit: true,
  anschriftAusland: false,
  strassenname: 'Musterweg',
  hausnummer: '1',
  postleitzahl: '12345',
  wohnort: 'Musterstadt',
  zahlungsweg: 'ueberweisung',
  iban: 'DE89370400440532013000',
  kontoinhaberSelbst: true,
  bezugPension: false,
  selbstLandwirtschaft: false,
  krankenkasse: 'Techniker Krankenkasse',
  versicherungsunternehmen: 'Muster-PKV',
  pkvBescheinigung: 'liegtBei',
  pkvAusland: false,
  pkvAngehoerigeEigene: false,
  pkvWiderspruch: false,
  pkvBestand2002: 'nein',
  pkvBestand2026: 'nein',
  gkvLetzte5Jahre: 'ja',
  kvBefreiung: 'nein',
  steuerart: 'elstam',
  steuerIdVorhanden: true,
  steuerId: '86095742719',
  dienstverhaeltnis: 'erstes',
  steuerklasse: '1',
  kinderfreibetraege: '0',
  freibetragAbrufen: false,
  kirchensteuer: 'keine',
  kinder: false,
  schulabschluss: 'abitur',
  berufsabschluss: 'bachelor',
  hochschule: 'Musterhochschule',
  sozialkasseBetrieb: 'nein',
  rvBefreiungWunsch: 'nein',
  rvVerzicht: 'nein',
  felegBezug: false,
  vorbeschJahr: false,
  aktivrenteMonat: 'nein',
};
const EMPLOYER: Answers = {
  agFirma: 'Muster GmbH',
  agNummernVorhanden: 'beide',
  agBetriebsnummerVorhanden: true,
  agBetriebsnummer: '12345671',
  agSteuernummer: '2181508150',
  agFamilienname: 'Musterfrau',
  agVorname: 'Erika',
  agPersonalnummer: '42',
  agVertragsbeginnAbweichend: false,
  agFrueherBeschaeftigt: false,
  agArbeitsortBundesland: 'BW',
  agPrivathaushalt: false,
  agLandwirtschaft: false,
  agSozialkasse: 'nein',
  agSeeschifffahrt: false,
  agAuslandSvBetrieb: false,
  agBetriebsart: 'keine',
  agAuszahlung: 'person',
  agHeimarbeit: false,
  agSonderstatus: 'keiner',
  agTaetigkeit: 'Verkauf',
  agKldb: '62102',
  agAusbildungsberuf: 'Kaufleute im Einzelhandel',
  agAusbildungEnde: '2029-02-28',
  agBeziehung: 'keine',
  agArbeitnehmerueberlassung: false,
  agBesteuerung: 'elstam',
  agBefristungsart: 'kalender',
  agBefristungAussicht: false,
  agBefristungsgrund: 'projekt',
  agBefristungSchriftlich: 'ja',
  agBefristungSchriftlichAm: '2026-02-01',
  agSaisonarbeit: false,
  agArbeitstageProWoche: '3',
  agWertguthaben: false,
  agUrlaubstage: '30',
  agUrlaubBezug: 'tage5',
  agVwl: false,
  agSchwerbehinderung: 'nein',
};

const cast = (one: Answers, job: Answers): Cast => ({
  person: { ...PERSON, ...one },
  arbeitgeber: { ...EMPLOYER, ...job },
});
const row = (columns: Answers) => [{ rowId: 'r1', ...columns }];

/** Another job of the person that runs on the first day of this one. */
export const nextTo = (job: Answers = {}): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs: row({
    jobArt: 'svpflichtig',
    jobArbeitgeber: 'Beispiel AG',
    jobEntgeltMonat: '2500.00',
    jobSeit: '2020-01-01',
    jobStundenWoche: '40.00',
    ...job,
  }),
});

type Case = (person?: Answers, employer?: Answers) => Cast;

/** One case per kind of employment; each takes further answers of the person and the employer. */
export const CASES = {
  feste: (p = {}, a = {}) => cast(person(p), employer(a)),
  ueberJaegPrivat: (p = {}, a = {}) =>
    cast(
      person({ krankenversicherung: 'privat', ...p }),
      employer({
        agMonatsentgelt: '7500.00',
        agUeberJaeg: true,
        agFirmenzahler: 'nichtFreiwillig',
        agArbeitszeitform: 'vollzeit',
        agWochenstunden: '40.00',
        ...a,
      }),
    ),
  minijob: (p = {}, a = {}) =>
    cast(
      person({ artLautVereinbarung: 'minijob', steuerart: 'pauschal2', ...p }),
      minijob({
        agBesteuerung: 'pauschal2',
        agPauschalsteuerAbgewaelzt: false,
        agWochenstunden: '8.00',
        ...a,
      }),
    ),
  aushilfe: (p = {}, a = {}) =>
    cast(
      student({ artLautVereinbarung: 'aushilfe', ...p }),
      shortTerm({
        agKurzfristigBis: '2026-04-30',
        agBefristetBis: '2026-04-30',
        agKurzfristigArbeitstage: '40',
        ...a,
      }),
    ),
  ausbildung: (p = {}, a = {}) =>
    cast(
      person({
        geburtsdatum: '2005-05-17',
        status: 'schulende',
        schulendeDatum: '2025-07-31',
        planNachSchule: 'ausbildung',
        artLautVereinbarung: 'ausbildung',
        ...p,
      }),
      training({ ...allowance('1000.00'), agAusserbetrieblich: false, ...a }),
    ),
  werkstudent: (p = {}, a = {}) =>
    cast(student({ artLautVereinbarung: 'werkstudent', ...p }), werkstudent(a)),
  pflichtpraktikum: (p = {}, a = {}) =>
    cast(
      student({ artLautVereinbarung: 'praktikum', praktikumArt: 'pflicht', ...p }),
      praktikum({ agPraktikumArt: 'pflichtStudium', ...a }),
    ),
  praktikum: (p = {}, a = {}) =>
    cast(
      student({ artLautVereinbarung: 'praktikum', praktikumArt: 'freiwillig', ...p }),
      praktikum(a),
    ),
  dualesStudium: (p = {}, a = {}) =>
    cast(
      student({ studienArt: 'dual', artLautVereinbarung: 'ausbildung', ...p }),
      training({ ...allowance('1000.00'), agBeschaeftigungsart: 'dualesStudium', ...a }),
    ),
  freiwilligendienst: (p = {}, a = {}) =>
    cast(
      person({
        status: 'dienst',
        dienstBis: '2026-12-31',
        artLautVereinbarung: 'freiwilligendienst',
        ...p,
      }),
      employer({ agBeschaeftigungsart: 'freiwilligendienst', agMonatsentgelt: '450.00', ...a }),
    ),
  altersrente: (p = {}, a = {}) =>
    cast(
      person({
        geburtsdatum: '1955-05-17',
        ...full,
        renteSeit: '2021-03-01',
        aktivrenteMonat: 'ja',
        ...p,
      }),
      employer(a),
    ),
  vorruhestand: (p = {}, a = {}) =>
    cast(
      person({ geburtsdatum: '1964-05-17', artLautVereinbarung: 'vorruhestand', ...p }),
      vorruhestand({ agVorruhestandBis: '2028-05-31', ...a }),
    ),
  aenderung: (p = {}, a = {}) =>
    cast(
      person(p),
      employer({
        agAnlass: 'aenderung',
        agErsteintritt: '2020-01-01',
        agAenderungWas: 'mehr Stunden',
        ...a,
      }),
    ),
  // Since 1.8.0: with the number known only what changed is asked (January 2027).
  nurAenderung: (p = {}, a = {}) =>
    cast(
      person({
        anlassPerson: 'aenderung',
        versicherungsnummer: '65170590M520',
        geaendert: ['nichts'],
        ...p,
      }),
      employer({
        agAnlass: 'aenderung',
        agVersicherungsnummer: '65170590M520',
        agErsteintritt: '2020-01-01',
        agAenderungWas: 'mehr Stunden',
        ...a,
      }),
    ),
  artOffen: (p = {}, a = {}) =>
    cast(
      person({ artLautVereinbarung: 'unbekannt', ruhendeBeschaeftigung: 'nein', ...p }),
      employer({ agBeschaeftigungsart: 'pruefen', ...a }),
    ),
  // Opens what no other case asks: the day somebody left working life, and whether the
  // Regelaltersgrenze is reached, which the birth date alone does not say (audit 2026-12-26).
  haushalt: (p = {}, a = {}) =>
    cast(
      person({
        geburtsdatum: '1960-10-01',
        status: 'haushalt',
        artLautVereinbarung: 'aushilfe',
        ragErreicht: 'nein',
        vorbeschJahr: true,
        vorbeschaeftigungen: row({
          vbArbeitgeber: 'Beispiel AG',
          vbVon: '2026-01-01',
          vbBis: '2026-02-20',
          vbArt: 'mehr',
          vbArbeitstage: '35',
          vbEntgeltMonat: '1500.00',
        }),
        ausgeschiedenSeit: '2026-02-21',
        ...p,
      }),
      shortTerm({
        agKurzfristigBis: '2026-04-30',
        agBefristetBis: '2026-04-30',
        agKurzfristigArbeitstage: '40',
        ...a,
      }),
    ),
} satisfies Record<string, Case>;
export type CaseName = keyof typeof CASES;

/** Further forms: the answers every contradiction of part (c) starts from. */
export const DIENSTWAGEN: Cast = {
  arbeitgeber: {
    agFirma: 'Muster GmbH',
    agFamilienname: 'Musterfrau',
    agVorname: 'Erika',
    agAngabenAb: '2026-03-01',
    agKennzeichen: 'KA-AB 123',
    agFahrzeug: 'Muster Kombi',
    agErstzulassung: '2024-05-02',
    agListenpreis: '40000.00',
    agSonderausstattung: '0.00',
    agAntrieb: 'verbrenner',
    agUeberlassenAb: '2026-03-01',
    agPrivatnutzung: true,
    agErsteTaetigkeitsstaette: 'ja',
    agErsteTaetigkeitsstaetteAnschrift: 'Musterweg 1, Musterstadt',
    agFahrtenWohnung: true,
    agPauschal15: false,
    agSonderfaelle: ['keine'],
  },
  person: {
    familienname: 'Musterfrau',
    vorname: 'Erika',
    wohnungAnschrift: 'Beispielweg 2, Musterstadt',
    entfernungKm: '12',
  },
};
export const AUSTRITT: Answers = {
  agFirma: 'Muster GmbH',
  agUnterzeichnerName: 'Max Muster',
  ansprechpartnerTelefon: '030 123456',
  agFamilienname: 'Musterfrau',
  agVorname: 'Erika',
  agBeendigungsart: 'kuendigungArbeitgeber',
  agSonderfall: 'keiner',
  agEndeArbeitsverhaeltnis: '2026-06-30',
  agFreistellung: 'keine',
  agBefristet: false,
  agKuendigungForm: 'papier',
  agKuendigungDatum: '2026-03-20',
  agKuendigungZugang: '2026-03-23',
  agKuendigungZustellung: 'persoenlich',
  agKuendigungArt: 'ordentlich',
  agKuendigungProbezeit: false,
  agKuendigungsschutzklage: 'nein',
  agKuendigungsgrund: 'betriebsbedingt',
  agAbfindungsangebot1a: true,
  agZusatzvereinbarung: false,
  agSozialauswahl: 'ja',
  agSozialauswahlGeprueft: false,
  agKuendigungsfristEinheit: 'monate',
  agKuendigungsfrist: '3',
  agKuendigungsfristZum: 'monatsende',
  agSonderregelKuendigung: false,
  agTaetigkeitZuletzt: 'Verkäuferin',
  agArbeitsortAbweichend: false,
  agWochenstunden: '40.00',
  agArbeitszeitGeaendert: false,
  agAbfindung: 'ja',
  agAbfindungBrutto: '10000.00',
  agAbfindungGrundlage: 'kschg1a',
  agAbfindungAuszahlung: 'einBetrag',
  agAbfindungEnthaeltEntgelt: false,
  agBetriebszugehoerigkeitSeit: '2015-04-01',
  agEntgeltUeberEnde: 'nein',
  agVorruhestand: 'nein',
  agResturlaub: 'nein',
  agUeberstunden: 'nein',
  agZeitkonto: false,
  agWertguthaben: false,
  agEinmalzahlungenEnde: 'nein',
  agDienstwagen: false,
  agVorschussDarlehen: false,
  agPfaendungNeu: false,
  agArbeitsbescheinigungVerlangt: ['nein'],
  agLetzteBeschaeftigung: false,
};
export const EIGENBELEG: Answers = {
  firma: 'Muster GmbH',
  ausstellerName: 'Max Muster',
  vorgangsart: 'ausgabe',
  vorgangsdatum: '2026-03-02',
  artAusgabe: 'porto',
  grundOhneOriginal: 'keinBeleg',
  zahlungsempfaenger: 'Post',
  ortDerAusgabe: 'Musterstadt',
  leistung: 'Briefmarken',
  betrieblicherAnlass: 'Angebote',
  inEuro: true,
  betrag: '20.00',
  zahlungsart: 'bar',
  kassenbuch: true,
  belegnummer: '7',
  ausstellungsdatum: '2026-03-02',
};

/** The Sofortmeldung: one case, the employer first or not makes no difference to the hand-over. */
export const SOFORTMELDUNG: Cast = {
  person: { ...PERSON, geburtsdatum: '1990-05-17' },
  arbeitgeber: { ...EMPLOYER, agBranche: 'bau', agBeschaeftigungsbeginn: '2026-03-01' },
};

/** The monthly report with one person and one marked day of absence ("YYYY-MM-DD:mark"). */
export const LOHNMELDUNG = (month: string, day: string): Cast => ({
  arbeitgeber: {
    abrechnungsmonat: month,
    agFirma: 'Muster GmbH',
    agBetriebsnummer: '12345671',
    mandantennummer: '10001',
    ansprechpartner: 'Max Muster',
    lohntabelle: {
      columns: [{ id: 'c1', kind: 'gehalt', number: null, label: 'Gehalt' }],
      rows: [
        {
          rowId: 'r1',
          number: null,
          name: 'Erika Musterfrau',
          leaves: false,
          cells: { c1: '2500.00' },
          rates: {},
          before: {},
          days: [day],
        },
      ],
    } as unknown as FieldValue,
    fragVormonat: false,
  },
});
export const SEPA_MANDAT: Cast = {
  kontoinhaber: {
    zahlungsempfaenger: 'Muster-Kanzlei',
    zahlungsempfaengerGlaeubigerId: 'DE98ZZZ09999999999',
    vertragMit: 'Muster GmbH',
    mandatKontoinhaberArt: 'identisch',
    mandatZahlungsart: 'wiederkehrend',
    weitereKontoinhaber: false,
    anschriftAusland: false,
    kontoinhaberStrasse: 'Musterweg 1',
    postleitzahl: '12345',
    kontoinhaberOrt: 'Musterstadt',
    iban: 'DE89370400440532013000',
    unterzeichnerName: 'Max Muster',
    unterschriftOrt: 'Musterstadt',
    unterschriftDatum: '2026-11-05',
  },
};
export const STEUERFREIGABE: Cast = {
  kanzlei: {
    mandantName: 'Erika Musterfrau',
    vorlageDatum: '2026-11-05',
    erklaerungen: ['est'],
    veranlagung: 'einzel',
  },
  mandant: {
    zustimmungMandant: 'Erika Musterfrau',
    zustimmungSchreibenVom: '2026-11-05',
    zustimmungErklaerungen: ['est'],
    zustimmungVeranlagung: 'einzel',
    unterzeichnerName: 'Erika Musterfrau',
  },
};
