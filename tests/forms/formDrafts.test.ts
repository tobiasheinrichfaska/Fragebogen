// Guards form-drafts/: drafts are valid definitions filed as form-drafts/<id>/<version>.json, never
// a version that is already published, newer than every published version of the same form, and
// they keep the field ids of published versions. Publishing = moving the file to forms/ and adding
// its hash to forms/published.json.
import { readdirSync } from 'node:fs';
import { FORM_ID, SEMVER, parseFormDefinition } from '../../src/logic/formDefinition';
import { checkFieldIdStability, compareVersions } from '../../src/logic/formRegistry';
import type { FormDefinition } from '../../src/logic/model';
import {
  DRAFTS_DIR,
  FORMS_DIR,
  definitionFiles,
  looseFiles,
  newestPublished,
  readJson,
  registeredFrom,
} from '../support/formFiles';

const drafts = definitionFiles(DRAFTS_DIR);
// Read once: parsing every published version per draft ran into the time limit under coverage.
const published: FormDefinition[] = definitionFiles(FORMS_DIR).map(
  ({ path }) => registeredFrom(readJson(path)).definition,
);

describe('form-drafts/', () => {
  // One test for all: since 2026-12-29 there may be no draft at all.
  it('every draft is a valid definition filed under its id and version', () => {
    for (const { folder, file, path } of drafts) {
      expect(folder).toMatch(FORM_ID);
      expect(file).toMatch(/\.json$/);
      const version = file.slice(0, -'.json'.length);
      expect(version, folder).toMatch(SEMVER);
      const parsed = parseFormDefinition(readJson(path));
      expect(parsed.ok ? [] : parsed.issues, `${folder}/${file}`).toEqual([]);
      expect(readJson(path)).toMatchObject({ id: folder, version });
    }
    // A folder left empty would be a draft nobody finds.
    const folders = readdirSync(DRAFTS_DIR, { withFileTypes: true }).filter((e) => e.isDirectory());
    expect(folders.map((e) => e.name).sort()).toEqual(
      [...new Set(drafts.map((d) => d.folder))].sort(),
    );
  });

  it('never drafts a version that is published already, and only newer ones', () => {
    const late = drafts.filter(({ folder, file }) => {
      const version = file.slice(0, -'.json'.length);
      return published.some((p) => p.id === folder && compareVersions(version, p.version) <= 0);
    });
    expect(late.map(({ folder, file }) => `${folder}/${file}`)).toEqual([]);
  });

  it('keeps every field id of the published versions', () => {
    const all = [
      ...published,
      ...drafts.map(({ path }) => registeredFrom(readJson(path)).definition),
    ];
    expect(checkFieldIdStability(all)).toEqual([]);
  });

  // Tobias 2026-10-30: "abroad?" decides how the postcode is asked, so it opens the address.
  it('asks "Liegt die Anschrift im Ausland?" first in every address section', () => {
    const publishedIds = [...new Set(definitionFiles(FORMS_DIR).map(({ folder }) => folder))];
    const current = [
      ...publishedIds.map((id) => newestPublished(id).definition),
      ...drafts.map(({ path }) => registeredFrom(readJson(path)).definition),
    ];
    const first = current.flatMap(({ id, sections }) =>
      sections
        .map((section) => section.fields.map((field) => field.id))
        .filter((ids) => ids.includes('anschriftAusland'))
        .map((ids) => [id, ids[0]]),
    );
    // Drafts and the newest published versions are both read; a form may have no such section.
    expect(first.length).toBeGreaterThan(0);
    expect(first).toEqual(first.map(([id]) => [id, 'anschriftAusland']));
  });

  it('contains nothing but definition folders and README.md', () => {
    expect(looseFiles(DRAFTS_DIR)).toEqual(['README.md']);
  });
});
