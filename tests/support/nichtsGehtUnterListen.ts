// Answers of the net "no answer goes under" that no rule, hint or mapping reads, each with the reason
// why the person who reads the document is enough. An answer without such a reason is a defect: it
// needs a hint, a rule or a line in the hand-over, not an entry here.

/** Field ("table.column") → reason; "field[a,b]" names the options nothing reads. */
export type ReadByPeople = Readonly<Record<string, string>>;

const FIRM = 'names the firm; the Kanzlei knows it by the client number the file was filed under';
const GUARDIAN = 'who signs for a minor; stands with the signature, the role itself is required';
const DETAIL = 'says more about an answer that is itself read, and is looked up from there';

const PERSONALFRAGEBOGEN: ReadByPeople = {
  'planNachSchule[studium,schule]': 'the two plans that never make a short-term job berufsmäßig',
  hochschule: 'which university is of no matter for contributions; needed for a query only',
  'ueber20hZeiten.ueber20hArbeitgeber': DETAIL,
  'ueber20hZeiten.ueber20hFerien': DETAIL,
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
  'agUnterlagen[arbeitsvertrag,lstbVorarbeitgeber,steuerId,svAusweis,kvNachweis,pkvBescheinigung,schulbescheinigung,immatrikulation,rentenbescheid,pensionsbescheid,schwerbehindertenausweis,kinderNachweise,a1,aufenthaltstitel,jarbschg,vwlVertrag,bav,elternzeitZustimmung,kirchensteuer,versorgungswerkBefreiung,sozialkasse]';

/** Per form; the drafts and the newest published versions must agree with it exactly. */
export const READ_BY_PEOPLE: Readonly<Record<string, ReadByPeople>> = {
  personalfragebogen: {
    ...PERSONALFRAGEBOGEN,
    [UNTERLAGEN]:
      'a checklist the Kanzlei compares with the answers (the question says so); a paper that contradicts an answer has the hint notOffered:agUnterlagen, see part (c)',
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
  austritt: {
    agFirma: 'heads the document; the Kanzlei files it by it',
    agBetriebsnummer:
      'stands on the Abmeldung and the Arbeitsbescheinigung; the payroll holds it already',
    agUnterzeichnerName: 'whom to call back; stands with the signature',
    agFamilienname: 'tells the payroll who leaves; no second role states a name to compare it with',
    agVorname: 'tells the payroll who leaves; no second role states a name to compare it with',
    agPersonalnummer:
      'tells the payroll who leaves; no second role states a number to compare it with',
    'agFreistellung[keine,widerruflich]':
      'neither moves the end of the employment; the kinds that may have a hint each',
    agBefristungVerlaengertAm:
      'the Arbeitsbescheinigung asks it: when the fixed term was last extended',
    agBefristungWeiterbeschaeftigung:
      'the Arbeitsbescheinigung asks it: whether staying on was held out',
    agKuendigungZustellung: 'the Arbeitsbescheinigung asks it: how the notice was delivered',
    agKuendigungProbezeit:
      'the Arbeitsbescheinigung asks it: the notice period that counts in the probation',
    agZusatzvereinbarung: 'the Arbeitsbescheinigung asks it: a further agreement about the end',
    agSozialauswahlAgentur:
      'the Arbeitsbescheinigung asks it: which agency checked the Sozialauswahl',
    agHaetteGekuendigtAm:
      'the Arbeitsbescheinigung asks it: the day of the notice the employer would have given',
    agHaetteGekuendigtZum: 'the Arbeitsbescheinigung asks it: the end that notice would have had',
    agKuendigungsfrist:
      'the Arbeitsbescheinigung asks it: the notice period; the form says that it is not computed',
    agKuendigungsfristZum: 'the Arbeitsbescheinigung asks it: the date the notice period runs to',
    agAusschlussWichtigerGrund:
      'the Arbeitsbescheinigung asks it: a notice for good cause although excluded (§ 158 SGB III)',
    agNurGegenAbfindungWichtigerGrund:
      'the Arbeitsbescheinigung asks it: the same where notice needs a payment (§ 158 SGB III)',
    'agAbfindungGrundlage[aufhebungsvertrag,abwicklungsvertrag,vergleich,sozialplan,tarifvertrag,sonstiges]':
      'the Arbeitsbescheinigung asks it: what the payment rests on; the offer of § 1a KSchG has its hint',
    agAbfindungAuszahlung: 'one amount or several: the payroll enters each in its month',
    agAbfindungEnthaeltEntgeltText:
      'the amounts with contributions inside the payment; the payroll splits them by hand',
    agAbfindungAuchBeiAgKuendigung:
      'the Arbeitsbescheinigung asks it: whether the payment was due after the notice of the employer too',
    agBetriebszugehoerigkeitSeit:
      'the Arbeitsbescheinigung asks it: the years in the firm; after the end it is refused',
    agEntgeltUeberEndeBis:
      'the Arbeitsbescheinigung asks it: until when pay goes on; before the end it is refused',
    agVorruhestandAb:
      'the Arbeitsbescheinigung asks it: when the Vorruhestandsleistung begins; the hint vorruhestand sends there',
    agVorruhestandProzent:
      'the Arbeitsbescheinigung asks it: how high the Vorruhestandsleistung is; the hint vorruhestand sends there',
    agUngewissGrund:
      'the Arbeitsbescheinigung asks it: why a payment is still open; the hint neueFassungNoetig asks for a new version',
    agUeberstundenAuszahlen: 'paid with the last payroll, entered by hand from the document',
    'agZeitkontoRegel[ausgleichBisEnde,auszahlen,minusVerrechnen,minusNichtVerrechnen]':
      'how the last payroll settles the account; each answer is an instruction of its own',
    agEinmalzahlungenEndeListe: 'paid with the last payroll, entered by hand row by row',
    'agEinmalzahlungenEndeListe.ezEndeArt': 'which payment the row is',
    'agEinmalzahlungenEndeListe.ezEndeBetrag': 'how much the row is',
    'agEinmalzahlungenEndeListe.ezEndeBemerkung': 'a remark on the row beside its amount',
    agUeberlassenBis: 'the last month with the benefit of the car; the payroll ends it by hand',
    agVorschussDarlehenText: 'the rest the last payroll takes back, as agreed',
    agZahlungenErbenText: 'the payments the hint todZahlungen is about',
    agAnschriftUnterlagen:
      'where to the last papers go; a limit of the form says that it is copied by hand',
    agBemerkungen: 'free text to the one who does the last payroll',
  },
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
  eigenbeleg: {
    firma: 'heads the voucher; whose expense it is',
    mandantennummer: 'files the voucher at the Kanzlei',
    ausstellerName: 'who issued the voucher; stands with the signature',
    'rechtsform[einzelunternehmen,personengesellschaft]':
      'both have Entnahmen and Einlagen; the Kapitalgesellschaft, which has none, has its hint',
    hinweisKapitalgesellschaft:
      'the person confirms having read what the hint of the same name tells the Kanzlei',
    bbGaststaette:
      'the voucher has to state it to be one: which bill of the restaurant it belongs to',
    bbRechnungsnummer: 'the voucher has to state it to be one: the number of that bill',
    bbAnlass: 'the voucher has to state it to be one: the occasion (§ 4 Abs. 5 S. 1 Nr. 2 EStG)',
    bbTeilnehmer:
      'the voucher has to state it to be one: who took part (§ 4 Abs. 5 S. 1 Nr. 2 EStG)',
    bbTrinkgeld: 'an amount of its own beside the bill, booked from the voucher',
    'artAusgabe[trinkgeld,porto,material,gebuehr,sonstiges]':
      'ordinary expenses without rules of their own; the special kinds have a hint each',
    geschenkEmpfaenger:
      'the hint on a gift sends the Kanzlei to the recipient, whose gifts of the year count together',
    bewirtungHinweis: 'the person confirms having read what the hint bewirtung tells the Kanzlei',
    'bewirtungOrt[betrieb,andererOrt]':
      'neither needs a bill of a restaurant; the restaurant and the home have a hint each',
    'grundOhneOriginal[keinBeleg,einbehalten,verweigert]':
      'each explains the missing receipt; those with a duty to try again have a hint',
    grundErlaeuterung:
      'the voucher has to state it to be one: why the receipt is missing, in words',
    'zweitschrift[vergeblich,nichtMoeglich]':
      'both say that no copy is to be had; only „not tried“ has its hint',
    zahlungsempfaenger: 'the voucher has to state it to be one: who was paid (GoBD Rz. 77)',
    ortDerAusgabe: 'the voucher has to state it to be one: where it was paid',
    leistung: 'the voucher has to state it to be one: what was bought (GoBD Rz. 77)',
    betrieblicherAnlass:
      'the voucher has to state it to be one: why it is an expense of the business (§ 4 Abs. 4 EStG)',
    bewirtungAnlass:
      'the voucher has to state it to be one: the occasion (§ 4 Abs. 5 S. 1 Nr. 2 EStG)',
    bewirtungTeilnehmer:
      'the voucher has to state it to be one: who took part (§ 4 Abs. 5 S. 1 Nr. 2 EStG)',
    waehrung: 'which currency the foreign amount is in; the hint on the conversion sends there',
    betragFremdwaehrung: 'the amount as paid; the hint on the conversion sends there',
    kassenBezeichnung: 'which cash book the voucher goes into',
    transitKassen: 'the two cash books the money moves between',
    entnahmePerson: 'whose private account the withdrawal is booked to',
    einlagePerson: 'whose private account the deposit is booked to',
    transitPerson: 'who carried the money, for a question later',
    entnahmeZweck: 'shows that it was private and no expense paid back',
    einlageHerkunft: 'shows that the money is no income (§ 4 Abs. 1 EStG)',
    transitGrund: 'says why the money moved',
  },
  // The report of the month is typed into the payroll by a person, line by line.
  lohnmeldung: {
    agFirma: 'heads the report; whose payroll it is',
    agBetriebsnummer: 'says whose payroll it is',
    mandantennummer: 'files the report at the payroll office',
    abgabetag: 'reminds the employer of the day the report is due; nothing is computed from it',
    ansprechpartner: 'whom to call back; stands with the signature',
    ansprechpartnerTelefon: 'how to call back',
    ansprechpartnerEmail: 'how to write back',
    lohnarten: 'offers the names of the Lohnarten for the rows below',
    mitarbeitende: 'the people of the month, worked through one by one',
    'mitarbeitende.maName':
      'one line of the monthly report, typed into the payroll as it stands: who it is',
    'mitarbeitende.maPersonalnummer':
      'one line of the monthly report, typed into the payroll as it stands: the number of the person',
    'mitarbeitende.maVerguetungsart[monatsentgelt,ausbildungsverguetung]':
      'both are an amount a month; only an hourly wage asks for hours',
    'mitarbeitende.maVerguetung':
      'one line of the monthly report, typed into the payroll as it stands: the pay; shown as changed when last month had another',
    'mitarbeitende.maVerguetungVormonat':
      'stands beside the new pay, so the document marks a change („geändert“)',
    'mitarbeitende.maAenderungAb':
      'one line of the monthly report, typed into the payroll as it stands: from when a new pay counts',
    'mitarbeitende.maScheidetAus':
      'one line of the monthly report, typed into the payroll as it stands: who leaves, for the Abmeldung',
    'mitarbeitende.maFehltage':
      'printed as days per kind; days outside the month have a hint, see part (c)',
    'mitarbeitende.maUrlaubStunden':
      'one line of the monthly report, typed into the payroll as it stands: the hours of the holidays at an hourly wage',
    'mitarbeitende.maKrankStunden':
      'one line of the monthly report, typed into the payroll as it stands: the hours of the sick days at an hourly wage',
    monatWerte: 'the values of the month, worked through row by row',
    'monatWerte.monatPerson':
      'one line of the monthly report, typed into the payroll as it stands: who gets the value',
    'monatWerte.monatLohnart':
      'one line of the monthly report, typed into the payroll as it stands: which Lohnart it is',
    'monatWerte.monatWert':
      'one line of the monthly report, typed into the payroll as it stands: the value',
    'monatWerte.monatBemerkung':
      'one line of the monthly report, typed into the payroll as it stands: a remark on it',
    vormonatWerte: 'the late values of the month before, worked through row by row',
    'vormonatWerte.vormonatPerson':
      'one line of the monthly report, typed into the payroll as it stands: who gets the late value',
    'vormonatWerte.vormonatLohnart':
      'one line of the monthly report, typed into the payroll as it stands: which Lohnart the late value is',
    'vormonatWerte.vormonatWert':
      'one line of the monthly report, typed into the payroll as it stands: the late value',
    'vormonatWerte.vormonatBemerkung':
      'one line of the monthly report, typed into the payroll as it stands: a remark on the late value',
    besonderheiten: 'free text to the payroll: whatever fits into no row',
  },
  'sepa-mandat': {
    glaeubigerStrasse:
      'printed in the mandate, where the debtor reads it before signing: the address of the creditor',
    glaeubigerPlzOrt:
      'printed in the mandate, where the debtor reads it before signing: the address of the creditor',
    glaeubigerLand:
      'printed in the mandate, where the debtor reads it before signing: the state of the creditor',
    mandantennummer: 'files the mandate at the Kanzlei; the reference is proposed from it',
    mandatsreferenz: 'the Kanzlei gives it and enters it with the mandate at its bank',
    kontoinhaberEmail:
      'where the pre-notification goes; the hint abweichenderKontoinhaber sends there',
    unterzeichnerName: 'who signs; compared with the typed signature by the verification',
    unterschriftOrt: 'the place at the signature, asked for by the rulebook only as text',
  },
  steuerfreigabe: {
    einschraenkungenKanzlei: 'written by the Kanzlei itself; shown to the client before signing',
    unterzeichnerName: 'who agrees; compared with the typed signature by the verification',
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

// --- What the hand-over need not say --------------------------------------------------------------

/**
 * Every field of a mapped form that the mapping does not write and `PAYROLL_NEEDS` does not list, by
 * the way it reaches the one at the payroll program all the same. The test holds each entry against
 * the definition, so none stands under a way it does not take.
 */
export interface NotHandedOver {
  /** Decides Personengruppe, Beitragsgruppen, Übergangsbereich or Tätigkeitsschlüssel, which are written. */
  proposal: readonly string[];
  /** A check hint reads it and tells the Kanzlei. */
  hint: readonly string[];
  /** Ends the questionnaire for a case it does not cover. */
  exclusion: readonly string[];
  /** Stands beside the box the Kanzlei fills in. */
  box: readonly string[];
  /** Only opens the question whose answer is written, see `GATES`. */
  gate: readonly string[];
  /** Compared with the same answer of the other role, which is written. */
  same: readonly string[];
  /** Read by a person: the reason stands here or in `READ_BY_PEOPLE`. */
  person: ReadByPeople;
}

/** The reasons of `READ_BY_PEOPLE` for these fields, whichever options they stand for. */
const reasonsOf = (ids: readonly string[]): ReadByPeople =>
  Object.fromEntries(
    ids.map((id) => [
      id,
      Object.entries(PERSONALFRAGEBOGEN).find(([name]) => name.split('[')[0] === id)?.[1] ?? '',
    ]),
  );

export const NOT_HANDED_OVER: Readonly<Record<string, NotHandedOver>> = {
  personalfragebogen: {
    proposal: [
      'status',
      'bezugPension',
      'ragErreicht',
      'grundsicherung',
      'elternzeitAnderswo',
      'schulart',
      'planNachSchule',
      'studienArt',
      'urlaubssemester',
      'fachsemester',
      'ueber20hJahr',
      'ueber20hZeiten',
      'beamtBeihilfe',
      'pensionArt',
      'pensionSeit',
      'teilrenteUeberZweiDrittel',
      'auslandsrenteArt',
      'emBefristetBis',
      'rvNieVersichert',
      'leistungArbeitslos',
      'selbstHauptberuf',
      'ruhendeBeschaeftigung',
      'weitereBeschaeftigung',
      'weitereJobs',
      'vorbeschJahr',
      'vorbeschaeftigungen',
      'ausgeschiedenSeit',
      'pkvBestand2002',
      'pkvBestand2026',
      'gkvLetzte5Jahre',
      'kvBefreiung',
      'kvBefreiungGrund',
      'rvBefreiungWunsch',
      'schulabschluss',
      'berufsabschluss',
      'agAnlass',
      'agVertragsbeginnAbweichend',
      'agLandwirtschaft',
      'agSvAusland',
      'agAusbildungsverguetung',
      'agErwartetMonat',
      'agUeberJaeg',
      'agFirmenzahler',
      'agBeschaeftigungsart',
      'agVorruhestandBetrag',
      'agNurSemesterferien',
      'agKurzfristigBis',
      'agKurzfristigArbeitstage',
      'agRahmenvereinbarung',
      'agPraktikumArt',
      'agVorlesungszeitStunden',
      'agRandzeiten',
      'agPraktikumBis',
      'agAusserbetrieblich',
      'agArbeitnehmerueberlassung',
      'agBefristet',
      'agArbeitszeitform',
      'agArbeitstageFest',
      'agArbeitstageProWoche',
      'agZyklusWochen',
      'agArbeitstageZyklus',
      'agStundenZyklus',
      'agMonatsstunden',
      'agJahresstunden',
      'agArbeitstageJahr',
      'agAbrufWochenstunden',
      'agAtzModell',
      'agAtzVon',
      'agAtzBis',
      'agAtzVorherStunden',
      'agRvBefreiungEingang',
    ],
    hint: [
      'deutscheStaatsangehoerigkeit',
      'anschriftAusland',
      'bezugRente',
      'schulendeDatum',
      'studienendeErwartet',
      'arbeitsuchendSeit',
      'elternzeitBis',
      'dienstBis',
      'selbstLandwirtschaft',
      'artLautVereinbarung',
      'praktikumArt',
      'gewaehlteKrankenkasse',
      'pkvBescheinigung',
      'steuerIdVorhanden',
      'steuerart',
      'kinder',
      'kinderNichtAbrufbar',
      'agNummernVorhanden',
      'agFrueherBeschaeftigt',
      'agArbeitsortBundesland',
      'agPrivathaushalt',
      'agFamilieLandwirtschaft',
      'agSvAuslandA1',
      'agBefristungsgrund',
      'agUnterlagen',
    ],
    exclusion: [
      'felegBezug',
      'agBetriebsart',
      'agHeimarbeit',
      'agEinrichtungTeilnehmer',
      'agAnBord',
      'agSonderstatus',
    ],
    box: [
      'krankenkasse',
      'versicherungsunternehmen',
      'pkvLetzteKrankenkasse',
      'kirchensteuerAndere',
    ],
    gate: [
      'namensbestandteile',
      'geburtsnameWieFamilienname',
      'geborenInDeutschland',
      'kontoinhaberSelbst',
      'freibetragAbrufen',
      'kinderSonderfaelle',
      'agSeeschifffahrt',
      'agAuslandSvBetrieb',
      'agAbrufGrenze',
    ],
    same: ['agFamilienname', 'agVorname'],
    person: {
      agPersonalnummer: 'the number the file is written for; stands on top of the hand-over',
      agUrlaubBezug: 'stands as a note at the holidays the mapping writes',
      sozialkasseBetrieb:
        'the employer names the Sozialkasse; the numbers of the person are named themselves',
      ...reasonsOf([
        'hochschule',
        'elternzeitZustimmung',
        'selbstStunden',
        'situationSonstiges',
        'taeglichHoechstStunden',
        'kvBefreiungAb',
        'vertretungName',
        'vertretungUnterschrift',
        'vertretung2Name',
        'agFirma',
        'agBetriebsnummer',
        'agSteuernummer',
        'agAenderungWas',
        'agSvAuslandStaat',
        'agLeistungslohn',
        'agPauschale',
        'agVorruhestandBis',
        'agAusbildungsberuf',
        'agTaetigkeit',
        'agBefristungsgrundText',
        'agAbrufGrenzeStunden',
        'agAbrufTagesstunden',
        'agErwartetStundenMonat',
        'agKontoGrenzen',
        'agKontoAusgleich',
        'agArbeitszeitAnderes',
        'agTarif',
        'agSbBehoerde',
        'agSbAktenzeichen',
      ]),
    },
  },
  sofortmeldung: {
    proposal: [],
    hint: ['deutscheStaatsangehoerigkeit'],
    exclusion: ['agBranche'],
    box: [],
    gate: [
      'namensbestandteile',
      'geburtsnameWieFamilienname',
      'geborenInDeutschland',
      'anschriftAusland',
    ],
    same: ['agFamilienname', 'agVorname'],
    person: {
      agPersonalnummer: 'the number the file is written for; stands on top of the hand-over',
      vertretungName: GUARDIAN,
      vertretungUnterschrift: GUARDIAN,
      vertretung2Name: GUARDIAN,
      agFirma: FIRM,
      agBetriebsnummer: FIRM,
    },
  },
};

/**
 * Fields no rule, hint or mapping reads because they only open or close other questions: what the
 * answer says shows in whether the next question is answered.
 */
export const GATES: Readonly<Record<string, ReadByPeople>> = {
  personalfragebogen: {
    namensbestandteile: 'title, prefix and suffix are written themselves',
    geburtsnameWieFamilienname: 'an own birth name is written; without one it is the family name',
    geborenInDeutschland: 'the state of birth is written, Germany where none is named',
    kontoinhaberSelbst: 'another holder of the account is written by name',
    freibetragAbrufen: 'the amount of the allowance is written itself',
    kinderSonderfaelle: 'the children it opens the table for have their hint',
    agSeeschifffahrt: 'opens the question on work on board, which ends the questionnaire',
    agAuslandSvBetrieb: 'opens the question per person on insurance abroad, which has its hints',
    agAbrufGrenze: 'a limit of the hours on call, stated in hours by the next question',
  },
  sofortmeldung: {
    namensbestandteile: 'title, prefix and suffix are written themselves',
    geburtsnameWieFamilienname: 'an own birth name is written; without one it is the family name',
    geborenInDeutschland: 'the state of birth is written, Germany where none is named',
  },
  dienstwagen: {
    arbeitgeberTaetigkeitsstaette: 'taken over from the employer, only to open or close questions',
    fahrtenErlaubt: 'taken over from the employer, only to open or close questions',
  },
  austritt: {
    agBefristet: 'the end and the kind of the fixed term are asked next',
    agSozialauswahlGeprueft: 'the agency that checked is asked next',
    agHaetteVertragswidrig: 'the warning is asked next',
    agAbmahnung: 'the day of the warning is asked next and has its hint',
    agAbfindungEnthaeltEntgelt: 'the amounts are asked next',
    agDienstwagen: 'the day the car goes back is asked next',
    agVorschussDarlehen: 'the rest and the agreement are asked next',
  },
  eigenbeleg: { geldtransitRichtung: 'the two sides of the transfer are asked next' },
  lohnmeldung: { fragVormonat: 'the rows of the month before are asked next' },
  'sepa-mandat': {
    kontoVorab: 'the account the Kanzlei enters is proposed to the holder, who sees and signs it',
    weitereKontoinhaber: 'the name and the right of the second holder are asked next',
    verfuegung: 'decides whether the second holder has to sign; the role itself is then required',
  },
};

/** What only the newer draft reads: a published version is frozen, the way out is its successor. */
export const PUBLISHED_UNREAD: Readonly<Record<string, readonly string[]>> = {
  'dienstwagen 1.2.0': ['agPauschal15'],
  'personalfragebogen 1.3.0': [
    'schulart[beruflich,abend]',
    'schulendeDatum',
    'planNachSchule[studium,arbeit,offen]',
    'studienendeErwartet',
    'ueber20hZeiten',
    'ueber20hZeiten.ueber20hVon',
    'ueber20hZeiten.ueber20hBis',
    'ueber20hZeiten.ueber20hStunden',
    'studienbeginnGeplant',
    'emBefristetBis',
    'arbeitsuchendSeit',
    'elternzeitBis',
    'dienstBis',
    'weitereJobs.jobRvBefreit',
    'pkvBescheinigung[liegtBei,keinZuschuss]',
    'gkvLetzte5Jahre[ja,teilweise]',
    'kvBefreiung[nein,unbekannt]',
    'kvBefreiungGrund',
    'agArbeitsortBundesland',
    'agAusbildungsverguetung.avGueltigAb',
    'agFirmenzahler[nichtFreiwillig,unbekannt]',
    'agArbeitstageProWoche',
    'agZyklusWochen',
    'agArbeitstageZyklus',
    'agStundenZyklus',
    'agArbeitstageJahr',
    'agAtzModell',
    'agAtzVon',
    'agAtzBis',
    'agAtzVorherStunden',
    'agUnterlagen[arbeitsvertrag,lstbVorarbeitgeber,steuerId,svAusweis,kvNachweis,pkvBescheinigung,schulbescheinigung,immatrikulation,praktikumOrdnung,rentenbescheid,pensionsbescheid,schwerbehindertenausweis,kinderNachweise,a1,aufenthaltstitel,jarbschg,vwlVertrag,bav,elternzeitZustimmung,kirchensteuer,versorgungswerkBefreiung,sozialkasse]',
  ],
};

/** Contradictions a published version does not name; its draft does. Keyed like above. */
export const PUBLISHED_SILENT: Readonly<Record<string, readonly string[]>> = {
  'dienstwagen 1.2.0': [
    'Fahrtenbuch against the proposed rate',
    'handed over before it was registered',
    'first private use by anyone after this hand-over',
  ],
  'personalfragebogen 1.3.0': [
    'already exempt, but no other Minijob',
    'the employer holds "praktikumOrdnung", the answers say otherwise',
    'pupil in full time',
    'pupil in a training',
    'school ends after the first day',
    'prescribed during studies, without studies',
    'retired without a pension',
    'in training elsewhere, no other job',
    'civil servant, no other job',
    'parental leave elsewhere, no other job',
    'unemployed next to a main job',
    'Arbeitslosengeld with 40 hours a week',
    'above the JAEG only by the employer',
    'no children, but Kinderfreibeträge',
    'no children, but Steuerklasse II',
    'Steuerklasse VI without any other employer',
    'old-age pension at 29',
    'old-age pension from before the birth',
    "survivor's pension from before the birth",
    'Pension wegen Alters at 32',
    'pension begins after the first day',
    'Pension begins after the first day',
    'studies end before the first day',
    'parental leave ends before the first day',
    'unemployed only after the first day',
    'proof of the disability ended before the first day',
    'severely disabled with a degree of 30',
    'gleichgestellt with a degree of 60',
    'full time with 10 hours a week',
    'part time with 40 hours a week',
    'Minijob with 40 hours a week',
    'Aushilfe whose contract runs on',
    'Aushilfe with more working days than days',
    'internship whose contract runs on',
    'training whose contract ends two years before it',
    'training whose contract runs on after it',
    'earlier job with more working days than days',
    'Ausbildungsvergütung without a training',
    'exempt in the other Minijob, not here',
    'says exempt elsewhere, the other Minijob is not',
    'Aktivrente in Steuerklasse VI without the confirmation',
  ],
};

const OPEN = 'not ticked it counts as open, as the question tells the employer; ';
/**
 * The papers of „agUnterlagen“ the other way round: an answer calls for one the employer has not ticked.
 * Either a pair of part (c) shows that the app asks for it, or the reason why its lack is enough.
 */
export const MISSING_PAPER: Readonly<Record<string, string | { pair: string }>> = {
  arbeitsvertrag: OPEN + 'no answer depends on it',
  lstbVorarbeitgeber: OPEN + 'only the yearly tax of the payroll needs it',
  steuerId: OPEN + 'the number itself is asked, and a hint names it when it is missing',
  svAusweis: OPEN + 'the number itself is asked, with a hint when it does not fit the person',
  kvNachweis: OPEN + 'the insurer is asked, and the payroll gets the membership by data exchange',
  pkvBescheinigung: { pair: 'private insurance, its certificate still to come' },
  kvBefreiungsbescheid: { pair: 'exempt from the KV, no notice' },
  schulbescheinigung: OPEN + 'a pupil has no hint about it, the status itself decides the keys',
  immatrikulation: OPEN + 'studies are proved each semester, so its lack at the start says little',
  praktikumOrdnung: OPEN + 'the kind of the internship is the statement of the employer',
  rentenbescheid: OPEN + 'kind and start of the pension are asked themselves',
  pensionsbescheid: OPEN + 'kind and start of the Pension are asked themselves',
  rvBefreiung: { pair: 'exemption wanted, no request' },
  rvVerzicht: { pair: 'waiver wanted, none signed' },
  schwerbehindertenausweis: OPEN + 'degree and dates of the proof are asked themselves',
  kinderNachweise: { pair: 'children the authorities cannot retrieve, no proof' },
  a1: { pair: 'insured in another state, no A1' },
  aufenthaltstitel: OPEN + 'citizens of the EU need none, and the state is asked',
  jarbschg: OPEN + 'only for minors, whom the role of the guardian shows',
  vwlVertrag: OPEN + 'contract number, institute and account are asked themselves',
  bav: OPEN + 'the contracts are asked themselves and named in the hand-over',
  elternzeitZustimmung: OPEN + 'the person is asked for the consent herself',
  kirchensteuer: OPEN + 'a limit of the form says that this declaration stays on paper',
  versorgungswerkBefreiung: { pair: 'Versorgungswerk without an exemption' },
  sozialkasse:
    OPEN + 'the Sozialkasse and the numbers are asked themselves and named in the hand-over',
};
