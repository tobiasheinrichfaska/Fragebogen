// Answers of the net "no answer goes under" that no rule, hint or mapping reads, each with the reason
// why the person who reads the document is enough. An answer without such a reason is a defect: it
// needs a hint, a rule or a line in the hand-over, not an entry here.

/** Field ("table.column") → reason; "field[a,b]" names the options nothing reads. */
export type ReadByPeople = Readonly<Record<string, string>>;

const FIRM = 'names the firm; the Kanzlei knows it by the client number the file was filed under';
const DOCUMENT = 'part of the document itself: what it says is what is wanted';
const GUARDIAN = 'who signs for a minor; stands with the signature, the role itself is required';
const DETAIL = 'says more about an answer that is itself read, and is looked up from there';

const PERSONALFRAGEBOGEN: ReadByPeople = {
  schulendeDatum: DETAIL,
  'planNachSchule[studium,schule]': 'the two plans that never make a short-term job berufsmäßig',
  hochschule: 'which university is of no matter for contributions; needed for a query only',
  'ueber20hZeiten.ueber20hArbeitgeber': DETAIL,
  'ueber20hZeiten.ueber20hFerien': DETAIL,
  arbeitsuchendSeit: DETAIL,
  elternzeitZustimmung: 'a job in parental leave elsewhere carries the mark of a rare case',
  selbstStunden: 'a self-employed person carries the mark of a rare case',
  situationSonstiges: 'the hint on the status "etwas anderes" sends the Kanzlei to this text',
  taeglichHoechstStunden: 'the hint on the pension names the limits of hours to compare it with',
  'weitereJobs.jobArbeitgeber': DETAIL,
  'weitereJobs.jobStaat': 'the hint on a job abroad sends the Kanzlei to the state',
  'vorbeschaeftigungen.vbArbeitgeber': DETAIL,
  'kvBefreiungGrund[jaeg,teilzeit,elternzeit,pflegezeit,arbeitslosengeld,rente,anderer]':
    'an exemption from the KV carries the mark of a rare case, and a hint asks for the notice',
  kvBefreiungAb:
    'an exemption from the KV carries the mark of a rare case, a hint asks for the notice',
  'kinderNichtAbrufbar.kindGeburtsdatum': 'a hint sends the Kanzlei to these children',
  'kinderNichtAbrufbar.kindMehrlinge': 'a hint sends the Kanzlei to these children',
  'kinderNichtAbrufbar.kindVerhaeltnis': 'a hint sends the Kanzlei to these children',
  'kinderNichtAbrufbar.kindVerstorben': 'a hint sends the Kanzlei to these children',
  'kinderNichtAbrufbar.kindNachweis': 'a hint sends the Kanzlei to these children',
  vertretungName: GUARDIAN,
  'vertretungUnterschrift[allein,einverstanden]': GUARDIAN,
  vertretung2Name: GUARDIAN,
  agFirma: FIRM,
  agBetriebsnummer: FIRM,
  agSteuernummer: FIRM,
  agAenderungWas: 'the change itself is a case of its own; this text says to a person what changes',
  'agArbeitsortBundesland[BW,BY,BE,BB,HB,HH,HE,MV,NI,NW,RP,SL,SN,ST,SH,TH]':
    'no state changes a proposal; the payroll takes church tax and holidays from the Betriebsstätte',
  agSvAuslandStaat: 'the hint on a person insured abroad sends the Kanzlei to the state',
  'agAusbildungsverguetung.avJahr': DETAIL,
  agLeistungslohn: 'the hand-over names this kind of pay as not written',
  agPauschale: 'the hand-over names this kind of pay as not written',
  agVorruhestandBis:
    'Vorruhestandsgeld carries the mark of a rare case and is named as not written',
  agAusbildungsberuf: 'the job title and the KldB code are what is reported',
  agTaetigkeit: 'the job title and the KldB code are what is reported',
  'agBefristungsgrund[krankheit,urlaub,mutterschutzElternzeit,erprobung,projekt]':
    'recorded for the personnel file; only a term without a Sachgrund has limits to check',
  agBefristungsgrundText: 'recorded for the personnel file',
  agAbrufGrenzeStunden: 'the hand-over names this model of working time as not written',
  agAbrufTagesstunden: 'the hand-over names this model of working time as not written',
  agErwartetStundenMonat: 'the hand-over names this model of working time as not written',
  agKontoGrenzen:
    'the rules of the working-time account; for the time recording, not the payroll file',
  agKontoAusgleich:
    'the rules of the working-time account; for the time recording, not the payroll file',
  agArbeitszeitAnderes: 'the hand-over names this model of working time as not written',
  agTarif: 'which collective agreement holds; pay, holidays and hours are asked themselves',
  agSbBehoerde: 'the proof of the disability, whose degree and dates the hand-over writes',
  agSbAktenzeichen: 'the proof of the disability, whose degree and dates the hand-over writes',
};

const UNTERLAGEN =
  'agUnterlagen[arbeitsvertrag,lstbVorarbeitgeber,steuerId,svAusweis,kvNachweis,pkvBescheinigung,schulbescheinigung,immatrikulation,praktikumOrdnung,rentenbescheid,pensionsbescheid,schwerbehindertenausweis,kinderNachweise,a1,aufenthaltstitel,jarbschg,vwlVertrag,bav,elternzeitZustimmung,kirchensteuer,versorgungswerkBefreiung,sozialkasse]';

/** Per form; the drafts and the newest published versions must agree with it exactly. */
export const READ_BY_PEOPLE: Readonly<Record<string, ReadByPeople>> = {
  personalfragebogen: {
    ...PERSONALFRAGEBOGEN,
    [UNTERLAGEN]:
      'a checklist the Kanzlei compares with the answers (the question says so); part (c) looks at those that contradict an answer',
  },
  sofortmeldung: {
    vertretungName: GUARDIAN,
    'vertretungUnterschrift[allein,einverstanden]': GUARDIAN,
    vertretung2Name: GUARDIAN,
    agFirma: FIRM,
    agBetriebsnummer: FIRM,
    'agBranche[bau,gastgewerbe,personenbefoerderung,logistik,schausteller,gebaeudereinigung,messebau,fleischwirtschaft,prostitution,sicherheit,friseurKosmetik]':
      'every one of these sectors has the duty; only "keiner" ends the questionnaire',
  },
  // The Kanzlei fills in the Arbeitsbescheinigung (§ 312 SGB III) from the document, question by
  // question in the order of the official form; nothing is handed over to a program.
  austritt: Object.fromEntries(
    [
      'agFirma',
      'agBetriebsnummer',
      'agUnterzeichnerName',
      'agFamilienname',
      'agVorname',
      'agPersonalnummer',
      'agFreistellung[keine,widerruflich]',
      'agBefristungVerlaengertAm',
      'agBefristungWeiterbeschaeftigung',
      'agKuendigungZustellung',
      'agKuendigungArt[fristlos,auslauffrist]',
      'agKuendigungProbezeit',
      'agAbfindungsangebot1a',
      'agZusatzvereinbarung',
      'agSozialauswahlAgentur',
      'agHaetteGekuendigtAm',
      'agHaetteGekuendigtZum',
      'agKuendigungsfrist',
      'agKuendigungsfristZum',
      'agAusschlussWichtigerGrund',
      'agNurGegenAbfindungWichtigerGrund',
      'agAbfindungGrundlage',
      'agAbfindungAuszahlung',
      'agAbfindungEnthaeltEntgeltText',
      'agAbfindungAuchBeiAgKuendigung',
      'agBetriebszugehoerigkeitSeit',
      'agEntgeltUeberEndeBis',
      'agVorruhestandAb',
      'agVorruhestandProzent',
      'agUngewissGrund',
      'agUeberstundenAuszahlen',
      'agZeitkontoRegel[ausgleichBisEnde,auszahlen,minusVerrechnen,minusNichtVerrechnen]',
      'agEinmalzahlungenEndeListe',
      'agEinmalzahlungenEndeListe.ezEndeArt',
      'agEinmalzahlungenEndeListe.ezEndeBetrag',
      'agEinmalzahlungenEndeListe.ezEndeBemerkung',
      'agUeberlassenBis',
      'agVorschussDarlehenText',
      'agZahlungenErbenText',
      'agAnschriftUnterlagen',
      'agBemerkungen',
    ].map((id) => [id, DOCUMENT]),
  ),
  dienstwagen: {
    agFirma: FIRM,
    agPersonalnummer: 'names the person besides her name',
    agKennzeichen: 'names the car; nothing hangs on it',
    agFahrzeug: 'names the car; nothing hangs on it',
    agErstzulassung: 'dates the list price asked right after it',
    agUeberlassenAb: 'from when the payroll adds the benefit; the document says so to a person',
    agUeberlassenBis: 'until when the payroll adds the benefit; the document says so to a person',
    'agNutzungsverbot[arbeitsvertrag,vereinbarung,betriebsvereinbarung]':
      'each of them is a ban that counts; only the waiver needs a look and has its hint',
  },
  eigenbeleg: Object.fromEntries(
    [
      'firma',
      'mandantennummer',
      'ausstellerName',
      'rechtsform[einzelunternehmen,personengesellschaft]',
      'hinweisKapitalgesellschaft',
      'bbGaststaette',
      'bbRechnungsnummer',
      'bbAnlass',
      'bbTeilnehmer',
      'bbTrinkgeld',
      'artAusgabe[trinkgeld,porto,material,gebuehr,sonstiges]',
      'geschenkEmpfaenger',
      'bewirtungHinweis',
      'bewirtungOrt[betrieb,andererOrt]',
      'grundOhneOriginal[keinBeleg,einbehalten,verweigert]',
      'grundErlaeuterung',
      'zweitschrift[vergeblich,nichtMoeglich]',
      'zahlungsempfaenger',
      'ortDerAusgabe',
      'leistung',
      'betrieblicherAnlass',
      'bewirtungAnlass',
      'bewirtungTeilnehmer',
      'waehrung',
      'betragFremdwaehrung',
      'kassenBezeichnung',
      'transitKassen',
      'entnahmePerson',
      'einlagePerson',
      'transitPerson',
      'entnahmeZweck',
      'einlageHerkunft',
      'transitGrund',
    ].map((id) => [id, DOCUMENT]),
  ),
  // The report of the month is typed into the payroll by a person, line by line.
  lohnmeldung: Object.fromEntries(
    [
      'agFirma',
      'agBetriebsnummer',
      'mandantennummer',
      'abgabetag',
      'ansprechpartner',
      'ansprechpartnerTelefon',
      'ansprechpartnerEmail',
      'lohnarten',
      'mitarbeitende',
      'mitarbeitende.maName',
      'mitarbeitende.maPersonalnummer',
      'mitarbeitende.maVerguetungsart[monatsentgelt,ausbildungsverguetung]',
      'mitarbeitende.maVerguetung',
      'mitarbeitende.maVerguetungVormonat',
      'mitarbeitende.maAenderungAb',
      'mitarbeitende.maScheidetAus',
      'mitarbeitende.maFehltage',
      'mitarbeitende.maUrlaubStunden',
      'mitarbeitende.maKrankStunden',
      'monatWerte',
      'monatWerte.monatPerson',
      'monatWerte.monatLohnart',
      'monatWerte.monatWert',
      'monatWerte.monatBemerkung',
      'vormonatWerte',
      'vormonatWerte.vormonatPerson',
      'vormonatWerte.vormonatLohnart',
      'vormonatWerte.vormonatWert',
      'vormonatWerte.vormonatBemerkung',
      'besonderheiten',
    ].map((id) => [id, DOCUMENT]),
  ),
  'sepa-mandat': Object.fromEntries(
    [
      'glaeubigerStrasse',
      'glaeubigerPlzOrt',
      'glaeubigerLand',
      'mandantennummer',
      'mandatsreferenz',
      'kontoinhaberEmail',
      'unterzeichnerName',
      'unterschriftOrt',
    ].map((id) => [id, DOCUMENT]),
  ),
  steuerfreigabe: {
    einschraenkungenKanzlei: 'written by the Kanzlei itself; shown to the client before signing',
    unterzeichnerName: DOCUMENT,
  },
};

/**
 * What a payroll needs to know of a new employee (§ 8 BVV, § 4 LStDV) and the Personalfragebogen
 * asks, whether or not the mapping knows it: the hand-over writes it or names it as not written, in
 * every kind of employment. Options: those that say something; none = any answer.
 */
export const PAYROLL_NEEDS: Readonly<Record<string, readonly string[]>> = {
  // Pay (§ 8 Abs. 1 Nr. 10 bis 12 BVV; § 4 Abs. 2 LStDV)
  agEntgeltArt: [
    'stundenlohn',
    'monatsentgelt',
    'ausbildungsverguetung',
    'leistungslohn',
    'pauschale',
  ],
  agEinmalzahlungen: [],
  agZuschlaege: [],
  agSachbezuege: [],
  agWeitereBezuege: [],
  agBav: ['arbeitgeber', 'umwandlung', 'beides'],
  agBavVertraege: [],
  agVwl: ['true'],
  // An older contract is paid into from the first day on; only a later start is news.
  agVwlSeit: ['2027-05'],
  // Wertguthaben are kept and recorded apart (§ 7d SGB IV, § 8 Abs. 1 Nr. 7 BVV)
  agWertguthaben: ['true'],
  // Tax: who pays it, and what the Lohnkonto must show (§ 4 Abs. 1, 2 LStDV)
  agBesteuerung: ['pauschal2', 'pauschal20', 'pauschal25', 'pauschal5', 'pruefen'],
  agPauschalsteuerAbgewaelzt: ['true'],
  dienstverhaeltnis: ['weiteres'],
  aktivrenteMonat: ['ja', 'unbekannt'],
  aktivrenteNichtAnderswo: ['true', 'false'],
  // Contributions of a private health insurance in the wage tax (§ 39 Abs. 4 Nr. 4 EStG)
  pkvAusland: ['true'],
  pkvAngehoerigeEigene: ['true'],
  pkvWiderspruch: ['true'],
  // Where contributions and reports go besides the Krankenkasse
  versorgungswerk: ['befreit'],
  versorgungswerkName: [],
  versorgungswerkNummer: [],
  agSozialkasse: ['ja'],
  agSozialkassen: [],
  agSozialkasseAndere: [],
  sozialkasseNummer: [],
  brancheSeit: [],
  // Unfallversicherung and Betriebsstätte
  agGefahrtarif: [],
  agBetriebsstaette: [],
  agKostenstelle: [],
  agAbteilung: [],
  agBefristetBis: [],
  agSchwerbehinderung: ['schwerbehindert', 'gleichgestellt'],
};
