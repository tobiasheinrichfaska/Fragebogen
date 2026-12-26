// Keeps docs/formulare/ in sync with the definitions: every published form and every draft has its
// generated catalogue, and nothing else lives there. `npm run catalogue` rewrites the files.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formCatalogue, tableCell, type CatalogueStatus } from '../../src/logic/catalogue';
import {
  DRAFTS_DIR,
  FIXTURE_FORMS_DIR,
  FORMS_DIR,
  definitionFiles,
  readJson,
  registeredFrom,
} from '../support/formFiles';

const CATALOGUE_DIR = fileURLToPath(new URL('../../docs/formulare/', import.meta.url));

const entries = [
  ...definitionFiles(FORMS_DIR).map((file) => ({ file, status: 'published' as CatalogueStatus })),
  ...definitionFiles(DRAFTS_DIR).map((file) => ({ file, status: 'draft' as CatalogueStatus })),
].map(({ file, status }) => {
  const form = registeredFrom(readJson(file.path));
  return { name: `${form.definition.id}-${form.definition.version}.md`, form, status };
});

describe('docs/formulare/', () => {
  it.each(entries.map((entry) => [entry.name, entry] as const))(
    '%s matches its definition',
    async (name, { form, status }) => {
      await expect(formCatalogue(form, status)).toMatchFileSnapshot(`../../docs/formulare/${name}`);
    },
  );

  // Review of the drafts 2026-11-15 (X-4): a table column's condition named its sibling column as
  // „(unbekanntes Feld)“, so the text the expert approves was incomplete.
  it('names every field a condition reads, also a column of the same table', () => {
    const unknown = entries
      .filter(({ form, status }) => formCatalogue(form, status).includes('(unbekanntes Feld)'))
      .map((entry) => entry.name);
    expect(unknown).toEqual([]);
  });

  // Audit 2026-12-23: the question and help of a table's further page and the heading of a station
  // were missing, so texts the person reads were approved unseen.
  it('shows the texts of further table pages and the heading of every station', () => {
    const missing = entries.flatMap(({ name, form, status }) => {
      const catalogue = formCatalogue(form, status);
      const pages = form.definition.sections
        .flatMap((section) => section.fields)
        .flatMap((field) => field.pages ?? []);
      return [
        ...pages.flatMap((page) => [
          `Frage: ${page.question}`,
          ...(page.help === undefined ? [] : [`Hilfe: ${page.help}`]),
        ]),
        ...form.definition.roles.map((role) => ` | ${role.stationHeading} |`),
      ]
        .filter((text) => !catalogue.includes(text.startsWith(' |') ? text : tableCell(text)))
        .map((text) => `${name}: ${text}`);
    });
    expect(missing).toEqual([]);
  });

  // Audit 2026-12-24: last month's pay read as an amount the employer enters, Person and Lohnart as
  // plain text.
  it('says what fills a column from last month and where suggestions come from', () => {
    const lohnmeldung = registeredFrom(
      readJson(join(FIXTURE_FORMS_DIR, 'lohnmeldung', '0.1.0.json')),
    );
    const lines = formCatalogue(lohnmeldung, 'draft').split('\n');
    const rows = (id: string) => lines.filter((line) => line.includes(`(${id})`)).join('\n');
    expect(rows('maVerguetungVormonat')).toContain(
      'Betrag in Euro, Wert des Vormonats aus der Spalte „Stundenlohn bzw. Monatsentgelt (brutto)“; wird nur angezeigt, nie eingegeben',
    );
    expect(lines.filter((line) => line.includes('Vorschläge aus der Angabe „'))).toHaveLength(4);
  });

  it('holds no catalogue of a removed form or draft', () => {
    const known = new Set(entries.map((entry) => entry.name));
    const stale = readdirSync(CATALOGUE_DIR).filter(
      (name) => name !== 'README.md' && !known.has(name),
    );
    expect(stale).toEqual([]);
  });
});
