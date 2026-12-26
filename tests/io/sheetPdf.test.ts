// The Erfassungsblatt of a hand-over as a PDF of its own for the Personalakte (Tobias 2026-10-31:
// "PDF auch für die Akte"): readable text, PDF/A markers, no script or attachment, file name with
// numbers only. Fictitious mapping and data.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import mappingsRaw from '../fixtures/export/beispiel.json';
import { readPdfText, type PdfJsLike } from '../../src/io/pdfReader';
import type { PdfFonts } from '../../src/io/pdfWriter';
import { writeSheetPdf } from '../../src/io/sheetPdf';
import { parseExportMappings } from '../../src/logic/exportMapping';
import { buildLugImport, neededInputs } from '../../src/logic/lugImport';
import type { Questionnaire } from '../../src/logic/model';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { keepForPdfa } from '../support/pdfaOut';
import { FOOTER_Y, pageEnds, pieces } from '../support/pdfPieces';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const font = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../assets/fonts/${name}`, import.meta.url)));
const FONTS: PdfFonts = {
  sans: font('NotoSans-Regular.subset.ttf'),
  bold: font('NotoSans-SemiBold.subset.ttf'),
  mono: font('NotoSansMono-Regular.subset.ttf'),
};
const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
const parsed = parseExportMappings(structuredClone(mappingsRaw));
if (!parsed.ok || !parsed.mappings[0]) throw new Error('fixture mapping does not decode');
const mapping = parsed.mappings[0];

function filled(role: string, values: Record<string, unknown>, base: Questionnaire) {
  let q = ok(startPart(base, form, role));
  for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, form, role, id, raw));
  return q;
}

const questionnaire = filled(
  'arbeitgeber',
  {
    agPersonalnummer: '42',
    agBeschaeftigungsbeginn: '02.11.2026',
    agEntgeltArt: 'monatsentgelt',
    agMonatsentgelt: '2.500,00',
    agBeschaeftigungsart: 'svpflichtig',
  },
  filled(
    'person',
    {
      familienname: 'Musterfrau',
      vorname: 'Erika',
      geburtsdatum: '17.05.1990',
      anschriftAusland: false,
      wohnort: 'Musterstadt',
      weitereBeschaeftigung: false,
      krankenversicherung: 'gesetzlich',
      krankenkasse: 'Muster-BKK',
    },
    createQuestionnaire(QUESTIONNAIRE_ID, form),
  ),
);

describe('Erfassungsblatt as PDF', () => {
  const entries = { mandantennummer: '123', mode: 'neu' as const, inputs: { lohnart: '2000' } };
  const result = buildLugImport(questionnaire, form.definition, mapping, entries);
  let written: Awaited<ReturnType<typeof writeSheetPdf>>;
  beforeAll(async () => {
    written = await writeSheetPdf(
      {
        questionnaire,
        definition: form.definition,
        mapping,
        result,
        inputs: neededInputs(questionnaire, form.definition, mapping, entries.inputs),
        mandant: '123',
        mode: 'neu',
        config: { kanzleiName: 'Musterkanzlei' },
        created: { local: '2026-10-31T10:00:00.000+01:00', utc: '2026-10-31T09:00:00.000Z' },
      },
      FONTS,
    );
    keepForPdfa('erfassungsblatt.pdf', written.bytes);
  }, 60_000);

  it('is named by numbers only (Gemeinsame Grundsätze § 9a BVV)', () => {
    expect(written.fileName).toBe(
      `Erfassungsblatt_LuG_M123_MA42_${QUESTIONNAIRE_ID.slice(0, 8)}.pdf`,
    );
  });

  it('shows whom it is about, what the Kanzlei entered, the values and what was left out', async () => {
    const text = await readPdfText(pdfjs as unknown as PdfJsLike, written.bytes);
    const all = text.lines.join('\n');
    for (const expected of [
      'Erfassungsblatt Beispielprogramm',
      'Mandant 123 · Mitarbeiter 42 (neu anlegen) · Musterfrau, Erika · Eintritt 02.11.2026',
      'Lohnart für das Gehalt: 2000',
      'Angabe im Fragebogen: Gesetzliche Krankenkasse: Muster-BKK',
      'Grundlage: noch kein abgeschlossener Teil',
      'Beispiel › Gehalt',
      '2500,00',
      // Audit 2026-12-26: the sheet says the file holds every value but the marked ones.
      'Hinweis: nicht übertragen',
      'Nicht übertragen – in Beispielprogramm selbst erfassen',
      'Betriebsnummer der Krankenkasse',
      'Im Beispielprogramm: Datei | Einlesen.',
      'Seite 1 von',
    ]) {
      expect(all).toContain(expected);
    }
  });

  // Audit 2026-12-24: the sheet for the personnel file showed a doubtful proposal like a sure one.
  it('names the proposals to check with their reason', async () => {
    const doubtful = { ...result, checks: ['Personengruppe: 101 – Als Minijob vorgesehen.'] };
    const sheet = await writeSheetPdf(
      {
        questionnaire,
        definition: form.definition,
        mapping,
        result: doubtful,
        inputs: [],
        mandant: '123',
        mode: 'neu',
        config: {},
        created: { local: '2026-10-31T10:00:00.000+01:00', utc: '2026-10-31T09:00:00.000Z' },
      },
      FONTS,
    );
    const textOf = async (bytes: Uint8Array) =>
      (await readPdfText(pdfjs as unknown as PdfJsLike, bytes)).lines.join('\n');
    const all = await textOf(sheet.bytes);
    expect(all).toContain('Vorschläge der App – bitte prüfen');
    expect(all).toContain('Personengruppe: 101 – Als Minijob vorgesehen.');
    expect(await textOf(written.bytes)).not.toContain('Vorschläge der App');
  });

  // Audit 2026-12-26: a change left the old pay in the program, and the sheet said nothing of it.
  it('names what an existing employee keeps in the program', async () => {
    const existing = { ...entries, mode: 'vorhanden' as const };
    const sheet = await writeSheetPdf(
      {
        questionnaire,
        definition: form.definition,
        mapping,
        result: buildLugImport(questionnaire, form.definition, mapping, existing),
        inputs: [],
        mandant: '123',
        mode: 'vorhanden',
        config: {},
        created: { local: '2026-10-31T10:00:00.000+01:00', utc: '2026-10-31T09:00:00.000Z' },
      },
      FONTS,
    );
    const textOf = async (bytes: Uint8Array) =>
      (await readPdfText(pdfjs as unknown as PdfJsLike, bytes)).lines.join('\n');
    const all = await textOf(sheet.bytes);
    expect(all).toContain('Frühere Einträge beendet die Datei nicht – in Beispielprogramm prüfen');
    expect(all).toContain('– Entgelt, auch Zulagen und vermögenswirksame Leistungen');
    expect(await textOf(written.bytes)).not.toContain('Frühere Einträge');
  });

  it('carries PDF/A markers, but no script, attachment or launch action', () => {
    const raw = Buffer.from(written.bytes).toString('latin1');
    expect(raw).toMatch(/pdfaid:part[^0-9]*2/);
    expect(raw).toMatch(/pdfaid:conformance[^A-Z]*U/);
    for (const forbidden of ['/JavaScript', '/JS ', '/EmbeddedFile', '/Launch', '/Encrypt']) {
      expect(raw).not.toContain(forbidden);
    }
  });
});

// Audit 2026-12-25: the lines beyond the end of the page were drawn off it, so the sheet lacked the end
// of the value without a word, while the import file carried it.
describe('Erfassungsblatt — a value longer than a page', () => {
  const entries = { mandantennummer: '123', mode: 'neu' as const, inputs: { lohnart: '2000' } };
  const base = buildLugImport(questionnaire, form.definition, mapping, entries);
  const words = Array.from({ length: 1_200 }, (_, i) => `w${i}`);

  it.each([0, 30, 55])('goes on over the next pages, after %i rows', async (rows) => {
    const row = (field: string) => ({ mask: 'Beispiel|Lang', field, value: 'x' });
    const sheet = [
      ...Array.from({ length: rows }, (_, i) => row(`Zeile ${i + 1}`)),
      { mask: 'Beispiel|Lang', field: 'Tätigkeit', value: words.join(' '), note: 'Bitte kürzen.' },
      row('Letzte Zeile'),
    ];
    const written = await writeSheetPdf(
      {
        questionnaire,
        definition: form.definition,
        mapping,
        result: { ...base, sheet, problems: [], notes: [], checks: [] },
        inputs: [],
        mandant: '123',
        mode: 'neu',
        config: {},
        created: { local: '2026-10-31T10:00:00.000+01:00', utc: '2026-10-31T09:00:00.000Z' },
      },
      FONTS,
    );
    const found = await pieces(written.bytes);
    const texts = found.flatMap(({ text }) => text.split(' '));
    expect(texts.filter((text) => /^w\d+$/.test(text))).toEqual(words);
    expect(found.filter(({ text }) => text.endsWith('(Fortsetzung)')).length).toBeGreaterThan(0);
    expect(found.map(({ text }) => text)).toEqual(
      expect.arrayContaining(['Tätigkeit', 'Hinweis: Bitte kürzen.', 'Letzte Zeile']),
    );
    expect(found.filter(({ y }) => y < 56 && y !== FOOTER_Y)).toEqual([]);
  });
});

// Audit 2026-12-23 (cycle 6): a heading reserved only its own height, so with the page nearly full
// it was drawn and its first row moved to the next page. Headings are bold, rows are not.
describe('Erfassungsblatt — where a page ends', () => {
  const entries = { mandantennummer: '123', mode: 'neu' as const, inputs: { lohnart: '2000' } };
  const base = buildLugImport(questionnaire, form.definition, mapping, entries);
  const sheetWith = (rows: number, list: 'problems' | 'notes' | 'checks' | 'none') =>
    writeSheetPdf(
      {
        questionnaire,
        definition: form.definition,
        mapping,
        result: {
          ...base,
          // Rows of one mask push the next heading line by line over the end of the page.
          sheet: [
            ...Array.from({ length: rows }, (_, i) => ({
              mask: 'Beispiel|Füllung',
              field: `Zeile ${i + 1}`,
              value: 'x',
            })),
            { mask: 'Beispiel|Danach', field: 'Erste Zeile danach', value: 'y' },
          ],
          problems: list === 'problems' ? ['Beispiel – Feld: selbst erfassen'] : [],
          notes: list === 'notes' ? ['Beispiel – Feld: bitte prüfen'] : [],
          checks: list === 'checks' ? ['Vorschlag: 101 – bitte prüfen'] : [],
        },
        inputs: [],
        mandant: '123',
        mode: 'neu',
        config: {},
        created: { local: '2026-10-31T10:00:00.000+01:00', utc: '2026-10-31T09:00:00.000Z' },
      },
      FONTS,
    );

  it('never ends a page with a heading', async () => {
    const ends: string[] = [];
    let pagesSeen = 1;
    for (const list of ['none', 'problems', 'notes', 'checks'] as const) {
      for (let rows = 30; rows <= 60; rows++) {
        const written = await sheetWith(rows, list);
        pagesSeen = Math.max(pagesSeen, written.pages);
        const found = await pieces(written.bytes);
        const bold = found.find((piece) => piece.text === 'Grundlage')?.font;
        // Without the heading's font the check below would pass empty.
        expect(bold, `${rows} rows`).toBeDefined();
        for (const end of pageEnds(found).slice(0, -1)) {
          if (end.font === bold) ends.push(`${list}, ${rows} rows: „${end.text}“ ends a page`);
        }
      }
    }
    // The sweep crossed a page break, or it proved nothing.
    expect(pagesSeen).toBeGreaterThan(1);
    expect(ends).toEqual([]);
  }, 300_000);
});
