// Answers a payroll needs although no field of the import file may take them: pay besides the regular
// pay, the bAV, the Sozialkasse, … (§ 8 BVV, § 4 LStDV). The mapping to the payroll program is data and
// may lack one; the hand-over then names the answer under „Nicht übertragen“ instead of saying nothing
// (December 2026). Per form, for every version of it: an id a version does not have is passed over.
import type { FieldId } from './model';

export interface PayrollFact {
  field: FieldId;
  /** Said of this answer instead of `NOT_IN_FILE`. */
  reason?: string;
  /** „Nein“ is an answer the payroll needs too. */
  alsoNo?: true;
  /** Only when this month lies after the one of that date field. */
  laterThan?: FieldId;
}

export const NOT_IN_FILE = 'steht nicht in der Importdatei, bitte im Lohnprogramm selbst erfassen';

/** Asked in one piece by every form; the program keeps two parts of it in fields of their own. */
export const BIRTH_NAME: FieldId = 'geburtsname';
export const BIRTH_NAME_PARTS =
  'Vorsatzwort und Namenszusatz des Geburtsnamens bitte im Lohnprogramm in ihre eigenen Felder eintragen';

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
  { field: 'agRvBefreiungEingang' },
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
  },
  { field: 'pkvAusland' },
  { field: 'pkvAngehoerigeEigene' },
  { field: 'pkvWiderspruch' },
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
