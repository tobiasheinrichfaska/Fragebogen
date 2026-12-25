// The two form folders on disk: forms/ (published and frozen) and form-drafts/ (under expert
// review, never bundled). Files are read lazily so that a misnamed file is reported, not thrown.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFormDefinition } from '../../src/logic/formDefinition';
import { compareVersions, definitionHash, type RegisteredForm } from '../../src/logic/formRegistry';

export const FORMS_DIR = fileURLToPath(new URL('../../forms/', import.meta.url));
export const DRAFTS_DIR = fileURLToPath(new URL('../../form-drafts/', import.meta.url));
/** Withdrawn versions kept only to test the engine (e.g. Sofortmeldung 0.1.0). */
export const FIXTURE_FORMS_DIR = fileURLToPath(new URL('../fixtures/forms/', import.meta.url));

export interface DefinitionFile {
  folder: string;
  file: string;
  path: string;
}

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function definitionFiles(dir: string): DefinitionFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((folder) =>
      readdirSync(join(dir, folder.name)).map((file) => ({
        folder: folder.name,
        file,
        path: join(dir, folder.name, file),
      })),
    );
}

export function looseFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export function registeredFrom(raw: unknown): RegisteredForm {
  const parsed = parseFormDefinition(raw);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return { definition: parsed.definition, definitionHash: definitionHash(parsed.definition) };
}

/** A version wherever it lies: published in forms/, or still a draft. */
export function formVersion(id: string, version: string): RegisteredForm {
  const paths = [FORMS_DIR, DRAFTS_DIR].map((dir) => join(dir, id, `${version}.json`));
  const path = paths.find((candidate) => existsSync(candidate));
  if (path === undefined) throw new Error(`no version ${version} of "${id}"`);
  return registeredFrom(readJson(path));
}

/** The newest published version of a form — for tests that mean "the current Sofortmeldung". */
export function newestPublished(id: string): RegisteredForm {
  const versions = readdirSync(join(FORMS_DIR, id))
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.slice(0, -'.json'.length))
    .sort(compareVersions);
  const newest = versions.at(-1);
  if (newest === undefined) throw new Error(`no published version of "${id}"`);
  return registeredFrom(readJson(join(FORMS_DIR, id, `${newest}.json`)));
}
