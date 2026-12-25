// The case collection (README.md): every *.json below this folder and every published example of
// tests/fixtures/sv-vorgaben/, one test per case, each in every form version it holds for.
import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseExportMappings, type ExportMapping } from '../../src/logic/exportMapping';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { ANLAGE_16 } from '../support/anlage16';
import { decodeCases, type Fall } from '../support/caseFormat';
import { asksHandOver, CASE_DAY, runCase } from '../support/caseRun';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import { EXAMPLES, exampleCase } from '../support/svExamples';

const DIR = fileURLToPath(new URL('./', import.meta.url));
const FILES = readdirSync(DIR, { recursive: true, encoding: 'utf8' })
  .filter((name) => name.endsWith('.json'))
  .sort();

/** Every version of a form, published or draft. */
const versionsOf = (() => {
  const known = new Map<string, RegisteredForm[]>();
  return (id: string) => {
    const versions =
      known.get(id) ??
      [...definitionFiles(FORMS_DIR), ...definitionFiles(DRAFTS_DIR)]
        .filter(({ folder }) => folder === id)
        .map(({ path }) => registeredFrom(readJson(path)));
    known.set(id, versions);
    return versions;
  };
})();

// The mapping of the payroll hand-over names the program's fields and exists only locally; without it
// such a case counts as skipped once the rest of it holds – a skip is not a pass (CLAUDE.md).
const MAPPING_FILE = join(DIR, '../../config/export.local.json');
const mappings = ((): readonly ExportMapping[] | undefined => {
  if (!existsSync(MAPPING_FILE)) return undefined;
  const parsed = parseExportMappings(readJson(MAPPING_FILE));
  return parsed.ok ? parsed.mappings : [];
})();

const SETS = FILES.map((file) => ({
  file,
  form: dirname(file),
  ...decodeCases(readJson(join(DIR, file)), file.endsWith('.local.json')),
}));
const MAPPABLE = EXAMPLES.filter((c) => c.nichtAbbildbar === undefined);
const PUBLISHED = MAPPABLE.map(exampleCase);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

function testsOf(cases: readonly Fall[], form: string) {
  it.for(cases.map((c) => [c.id, c.titel, c] as const))('%s %s', ([, , fall], { skip }) => {
    vi.setSystemTime(new Date(`${fall.tag ?? CASE_DAY}T12:00:00`));
    expect(runCase(fall, versionsOf(form), mappings)).toEqual([]);
    if (mappings === undefined && asksHandOver(fall)) {
      skip('everything but the payroll hand-over holds; that needs the local mapping');
    }
  });
}

describe('the collection', () => {
  it.each(SETS)('$file is well-formed and lies in the folder of its form', (set) => {
    expect(set.issues).toEqual([]);
    // Left from the converter: nobody has written the facts yet.
    const drafts = set.faelle.filter((c) => /TODO/.test(`${c.titel} ${c.sachverhalt}`));
    expect(drafts.map(({ id }) => id)).toEqual([]);
    expect(versionsOf(set.form).length, `versions of "${set.form}"`).toBeGreaterThan(0);
    expect(basename(set.file)).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*(\.local)?\.json$/);
  });

  it('names every case once', () => {
    const ids = [...SETS.flatMap(({ faelle }) => faelle), ...PUBLISHED].map(({ id }) => id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(ids.length).toBeGreaterThan(MAPPABLE.length);
  });

  // A wanted key no report may carry is a mistake in the case; „prüfen“ marks the known conflicts.
  it('wants no Beitragsgruppen that DEÜV Anlage 16 forbids, unless to be checked', () => {
    const wrong = SETS.flatMap(({ faelle }) => faelle).flatMap(({ id, erwartet }) => {
      const { personengruppe, beitragsgruppen } = erwartet.vorschlaege ?? {};
      const allowed = ANLAGE_16[personengruppe?.wert ?? ''];
      const digits = beitragsgruppen?.wert ?? '';
      if (!allowed || personengruppe?.pruefen === true || beitragsgruppen?.pruefen === true) {
        return [];
      }
      const fits = [...digits].every((digit, i) => digit === '?' || allowed[i]?.includes(digit));
      return fits ? [] : [`${id}: ${personengruppe?.wert ?? ''} · ${digits}`];
    });
    expect(wrong).toEqual([]);
  });
});

describe.each(SETS.map(({ file, form, faelle }) => [file, form, faelle] as const))(
  '%s',
  (_file, form, faelle) => {
    testsOf(faelle, form);
  },
);

describe('tests/fixtures/sv-vorgaben: the published examples', () => {
  testsOf(PUBLISHED, 'personalfragebogen');
});
