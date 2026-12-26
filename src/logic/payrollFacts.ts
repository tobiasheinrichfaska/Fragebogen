// Answers a payroll needs although no field of the import file may take them: pay besides the regular
// pay, the bAV, the Sozialkasse, … (§ 8 BVV, § 4 LStDV). The mapping to the payroll program is data and
// may lack one; the hand-over then names the answer under „Nicht übertragen“ instead of saying nothing
// (December 2026). Per form, for every version of it: an id a version does not have is passed over.
import type { Condition, FieldId } from './model';

/** Kinds of jobs in which an answer means nothing to the payroll: then nothing is to be entered. */
interface NoEffect {
  /** While one of these is the proposed Personengruppe. */
  personengruppen?: readonly string[];
  /** While this holds over the answers. */
  when?: Condition;
  /** Said of the answer instead of asking to enter it. */
  reason: string;
}

export interface PayrollFact {
  field: FieldId;
  /** Said of this answer instead of `NOT_IN_FILE`. */
  reason?: string;
  /** „Nein“ is an answer the payroll needs too. */
  alsoNo?: true;
  /** Only when this month lies after the one of that date field. */
  laterThan?: FieldId;
  noEffect?: NoEffect;
}

export const NOT_IN_FILE = 'steht nicht in der Importdatei, bitte im Lohnprogramm selbst erfassen';

/** Asked in one piece by every form; the program keeps two parts of it in fields of their own. */
export const BIRTH_NAME: FieldId = 'geburtsname';
export const BIRTH_NAME_PARTS =
  'Vorsatzwort und Namenszusatz des Geburtsnamens bitte im Lohnprogramm in ihre eigenen Felder eintragen';

/** The questionnaire says that an employment goes on with other terms, so the program knows it. */
export const STATES_CHANGE: Condition = { field: 'agAnlass', equals: 'aenderung' };
/** The question on the pay; a form without it (Sofortmeldung) changes no pay in the program. */
export const PAY_KIND: FieldId = 'agEntgeltArt';

/** The jobs in which nobody is a Minijobber; 190 may be one. */
const NO_MINIJOB = [
  ...['101', '102', '103', '105', '106', '108', '110'],
  ...['119', '120', '121', '122', '123'],
];
/** A flat-rate wage tax leaves the contributions of a private health insurance aside. */
const FLAT_TAX: NoEffect = {
  when: { field: 'agBesteuerung', in: ['pauschal2', 'pauschal20', 'pauschal25', 'pauschal5'] },
  reason:
    'zählt nur bei der Lohnsteuer nach Steuerklasse, bei pauschaler Lohnsteuer ist hier nichts zu erfassen',
};

const PERSONALFRAGEBOGEN: readonly PayrollFact[] = [
  // Pay besides the regular pay
  { field: 'agEinmalzahlungen' },
  { field: 'agZuschlaege' },
  { field: 'agSachbezuege' },
  { field: 'agWeitereBezuege' },
  { field: 'agBav' },
  { field: 'agBavVertraege' },
  { field: 'agWertguthaben' },
  {
    field: 'agVwlSeit',
    laterThan: 'agBeschaeftigungsbeginn',
    reason:
      'der Vertrag beginnt erst nach der Beschäftigung, bitte den Beginn im Lohnprogramm selbst prüfen und eintragen',
  },
  // The request for the freedom from the RV: only its key is written (§ 8 Abs. 2 Nr. 4a BVV)
  {
    field: 'agRvBefreiungEingang',
    // A request held since a Minijob that became another job (GfR 2026 B 2.2.4.1, audit 2026-12-26)
    noEffect: {
      personengruppen: NO_MINIJOB,
      reason:
        'wirkt nur im Minijob, nach dem Vorschlag zur Personengruppe ist hier nichts zu erfassen',
    },
  },
  // Sozialkasse
  { field: 'agSozialkasse' },
  { field: 'agSozialkassen' },
  { field: 'agSozialkasseAndere' },
  { field: 'sozialkasseNummer' },
  { field: 'brancheSeit' },
  // Wage tax
  {
    field: 'aktivrenteNichtAnderswo',
    alsoNo: true,
    reason: 'die Bestätigung gehört zum Lohnkonto (§ 3 Nr. 21 EStG)',
    noEffect: {
      personengruppen: ['109', '110'],
      reason:
        'im Minijob und in einer kurzfristigen Aushilfe gibt es keine Aktivrente, hier ist nichts zu erfassen',
    },
  },
  { field: 'pkvAusland', noEffect: FLAT_TAX },
  { field: 'pkvAngehoerigeEigene', noEffect: FLAT_TAX },
  { field: 'pkvWiderspruch', noEffect: FLAT_TAX },
];

const PAYROLL_FACTS: Readonly<Record<string, readonly PayrollFact[]>> = {
  personalfragebogen: PERSONALFRAGEBOGEN,
};

// Own keys only: a form id from a crafted file may be „constructor“.
export const payrollFactsOf = (formId: string): readonly PayrollFact[] =>
  Object.hasOwn(PAYROLL_FACTS, formId) ? (PAYROLL_FACTS[formId] ?? []) : [];

/** Answers that say there is nothing to hand over. */
const NOTHING: ReadonlySet<unknown> = new Set([false, 'nein', 'keine', 'keiner']);
export const saysNothing = (value: unknown): boolean => NOTHING.has(value);
