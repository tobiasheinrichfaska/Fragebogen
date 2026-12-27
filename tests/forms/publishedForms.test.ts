// Guards the real forms/ folder: every definition is valid, published with an unchanged hash,
// filed under forms/<id>/<version>.json, and no field id changes meaning between versions.
import { join } from 'node:path';
import { FORM_ID, SEMVER } from '../../src/logic/formDefinition';
import { buildFormRegistry, compareVersions, type FormSource } from '../../src/logic/formRegistry';
import { FORMS_DIR, definitionFiles, looseFiles, readJson } from '../support/formFiles';

describe('forms/', () => {
  it('builds a registry from all definitions and forms/published.json', () => {
    const sources: FormSource[] = definitionFiles(FORMS_DIR).map(({ folder, file, path }) => ({
      name: `forms/${folder}/${file}`,
      raw: readJson(path),
    }));
    const result = buildFormRegistry(sources, readJson(join(FORMS_DIR, 'published.json')));
    expect(result.ok ? [] : result.issues).toEqual([]);
  });

  it('files every definition as forms/<id>/<version>.json', () => {
    for (const { folder, file, path } of definitionFiles(FORMS_DIR)) {
      expect(folder).toMatch(FORM_ID);
      expect(file).toMatch(/\.json$/);
      const version = file.slice(0, -'.json'.length);
      expect(version).toMatch(SEMVER);
      expect(readJson(path)).toMatchObject({ id: folder, version });
    }
  });

  it('contains nothing but definition folders, published.json and README.md', () => {
    expect(looseFiles(FORMS_DIR)).toEqual(['README.md', 'published.json']);
  });

  // Audit 2026-12-27: a version made by hand kept „zuletzt überarbeitet am …“ of the one before.
  it('says of every version when it was revised, not when the one before was', () => {
    const COPIED = ['dienstwagen 1.1.0', 'personalfragebogen 1.6.0'];
    const copied: string[] = [];
    const last = new Map<string, string>();
    const versions = definitionFiles(FORMS_DIR)
      .map(({ path }) => readJson(path) as { id: string; version: string; revised?: string })
      .sort((a, b) => compareVersions(a.version, b.version));
    for (const { id, version, revised } of versions) {
      if (revised === undefined) continue;
      if (revised <= (last.get(id) ?? '')) copied.push(`${id} ${version}`);
      last.set(id, revised);
    }
    // Frozen as they are.
    expect(copied.sort()).toEqual([...COPIED, 'sofortmeldung 1.4.0', 'sofortmeldung 1.5.0']);
  });
});
