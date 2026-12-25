// The published examples of tests/fixtures/sv-vorgaben/ (official and insurer sources, each with its
// place, proof status and expected keys), and each as a case of the standard format — the one place
// that reads these files, so they stay where docs/sv-vorgaben/ points and are never copied.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Fall } from './caseFormat';
import { readJson } from './formFiles';
import { wanted, type Answers, type Aspect, type Expected } from './svCase';

export interface Example {
  file: string;
  id: string;
  titel: string;
  quelle: { dokument: string; fundstelle: string; kurz: string; url?: string };
  sachverhalt: string;
  pruefstatus: Record<string, string>;
  erwartet: Expected;
  person: Answers;
  arbeitgeber: Answers;
  nichtAbbildbar?: string;
  angepasst?: string;
  hinweis?: string;
}

const DIR = fileURLToPath(new URL('../fixtures/sv-vorgaben/', import.meta.url));
export const EXAMPLE_FILES = readdirSync(DIR)
  .filter((name) => name.endsWith('.json'))
  .sort();
export const EXAMPLES: Example[] = EXAMPLE_FILES.flatMap((file) => {
  const raw = readJson(join(DIR, file)) as { faelle: Omit<Example, 'file'>[] };
  return raw.faelle.map((c) => ({ ...c, file }));
});

export interface Deviation {
  /** What the app proposes today. */
  app: Partial<Record<Aspect, string>>;
  /** A key of DEVIATION_GROUPS. */
  gruppe: string;
}

// Causes why the app differs from an official example, by letter, and the cases concerned. Both are
// empty: every deviation found so far is fixed (CLAUDE.md, „Official examples as tests“). A new one is
// listed here until it is decided; a fix of the definition makes the test fail until its entry is removed.
export const DEVIATION_GROUPS: Record<string, string> = {};
export const KNOWN_DEVIATIONS: Record<string, Deviation> = {};

/** The example in the standard format: tested with every version of the Personalfragebogen. */
export function exampleCase(c: Example): Fall {
  const { pgr, bgr, uebergang } = { ...wanted(c.erwartet), ...KNOWN_DEVIATIONS[c.id]?.app };
  const value = (wert: string | undefined) => (wert === undefined ? undefined : { wert });
  return {
    id: c.id,
    titel: c.titel,
    herkunft: { beispiel: c.quelle.dokument, stelle: c.quelle.fundstelle },
    sachverhalt: c.sachverhalt,
    fassungen: { ab: '1.0.0' },
    antworten: { person: c.person, arbeitgeber: c.arbeitgeber },
    erwartet: {
      vorschlaege: Object.fromEntries(
        Object.entries({
          personengruppe: value(pgr),
          beitragsgruppen: value(bgr),
          uebergangsbereich: value(uebergang),
        }).filter(([, wanted]) => wanted !== undefined),
      ) as Record<string, { wert: string }>,
    },
    frueher: [],
  };
}
