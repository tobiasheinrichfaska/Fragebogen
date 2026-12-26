// Audit 2026-12-26: the PDF for the personnel file printed „Nguyễn“ and „GROẞMANN“ with replacement
// characters — in the answers, the signature line and the typed signature — and nobody was told.
// The fonts now have every letter of the Latin script in names; where a character is still missing,
// the PDF, the Erfassungsblatt and the message about them say so. Fictitious names.
import fontkit from '@cantoo/fontkit';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import mappingsRaw from '../fixtures/export/beispiel.json';
import type * as Files from '../../src/io/files';
import { readPdfText, type PdfJsLike } from '../../src/io/pdfReader';
import {
  printable,
  REPLACED_NOTE,
  writeQuestionnairePdf,
  type PdfFonts,
} from '../../src/io/pdfWriter';
import { decodePackage } from '../../src/logic/dataPackage';
import { decodeDataLines } from '../../src/logic/dataPages';
import { parseExportMappings } from '../../src/logic/exportMapping';
import { registryOf } from '../../src/logic/formRegistry';
import { canonicalize } from '../../src/logic/jcs';
import { buildLugImport } from '../../src/logic/lugImport';
import {
  answer,
  seal,
  startNewVersion,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { createPdf, createSheetPdf } from '../../src/ui/pdfActions';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { keepForPdfa } from '../support/pdfaOut';
import { note } from '../support/sample';
import { completeSofortmeldung } from '../support/sofortmeldungSession';

const out = vi.hoisted((): { bytes: Uint8Array } => ({ bytes: new Uint8Array() }));
vi.mock('../../src/io/files', async (original) => ({
  ...(await original<typeof Files>()),
  handOut: (name: string, bytes: Uint8Array) => {
    out.bytes = bytes;
    return { name, delivery: { download: true, buttons: [] } };
  },
}));

const font = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../assets/fonts/${name}`, import.meta.url)));
const FONTS: PdfFonts = {
  sans: font('NotoSans-Regular.subset.ttf'),
  bold: font('NotoSans-SemiBold.subset.ttf'),
  mono: font('NotoSansMono-Regular.subset.ttf'),
};
const REPLACEMENT = String.fromCodePoint(0xfffd);
const linesOf = async (bytes: Uint8Array) =>
  (await readPdfText(pdfjs as unknown as PdfJsLike, bytes)).lines;

/** The person signs again under another name, typed as the signature too. */
function named(vorname: string, familienname: string): Session {
  const must = (result: SessionResult): Session => {
    if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
    return result.session;
  };
  const at = { local: '2026-10-30T10:00:00.000+01:00', utc: '2026-10-30T09:00:00.000Z' };
  const draft = must(startNewVersion(completeSofortmeldung(), 'person'));
  return must(
    seal(must(answer(must(answer(draft, 'familienname', familienname)), 'vorname', vorname)), {
      nonce: '7'.repeat(32),
      systemNote: note(at.local, at.utc, ['keyboard']),
      signature: { method: 'typed', name: `${vorname} ${familienname}` },
      now: at,
    }),
  );
}

const write = (session: Session) =>
  writeQuestionnairePdf(
    {
      questionnaire: session.questionnaire,
      form: session.form,
      origin: 'published',
      config: {},
      created: { local: '2026-10-30T11:00:00.000+01:00', utc: '2026-10-30T10:00:00.000Z' },
    },
    FONTS,
  );

describe('the letters the fonts have', () => {
  it.each(['sans', 'bold'] as const)('are exactly those printed (%s)', (name) => {
    const glyphs = new Set(
      (fontkit.create(FONTS[name]) as unknown as { characterSet: number[] }).characterSet,
    );
    expect(glyphs.size).toBeGreaterThan(900);
    for (let code = 0x20; code <= 0xfffc; code++) {
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const char = String.fromCodePoint(code);
      const name = `U+${code.toString(16)}`;
      expect([name, printable(char) === char]).toEqual([name, glyphs.has(code)]);
    }
  });

  it('write an arrow out, which they lack', () => {
    expect(printable('Hauptkasse → Kasse Filiale Nord ← ↑')).toBe(
      `Hauptkasse -> Kasse Filiale Nord <- ${REPLACEMENT}`,
    );
  });

  it.each([
    ['Vietnamese', 'Nguyễn Thị Hồng Phượng, Trần Đức Ưng'],
    ['German capitals', 'GROẞMANN'],
    ['Azerbaijani', 'Əliyeva, Məmmədov'],
    ['Romanian, Turkish, Croatian', 'Ștefănescu, Yıldız Güneş, Đorđević'],
    ['Hausa', 'Ɓala Ɗanjuma, ɓala ɗanjuma'],
    ['transliterated', 'Ḥusain, Oʻzbek, Oʼzbek, ʿAlī, Ṣāliḥ'],
  ])('print %s names whole', (_, text) => {
    expect(printable(text)).toBe(text);
  });
});

describe('the questionnaire PDF', () => {
  it('shows Vietnamese letters and a capital ẞ in answers, signature line and signature', async () => {
    const session = named('Thị Hồng', 'Nguyễn-GROẞMANN');
    const written = await write(session);
    keepForPdfa('sofortmeldung-namen.pdf', written.bytes);
    const lines = await linesOf(written.bytes);
    expect(lines.filter((line) => line.includes('MANN'))).toEqual([
      'Familienname Nguyễn-GROẞMANN [2]',
      // The end of the signature line, which is broken here.
      'Nguyễn-GROẞMANN',
      'Getippter Name: Thị Hồng Nguyễn-GROẞMANN',
    ]);
    expect(lines.join('\n')).not.toContain(REPLACEMENT);
    expect(lines.join('\n')).not.toContain('Schriftzeichen');
    expect(written.replaced).toBe(false);
    const raw = Buffer.from(written.bytes).toString('latin1');
    expect(raw).toMatch(/pdfaid:part[^0-9]*2/);
    expect(raw).toMatch(/pdfaid:conformance[^A-Z]*U/);

    const data = decodeDataLines(lines);
    if (!data.ok) throw new Error(data.issue);
    const read = decodePackage(JSON.parse(data.text), registryOf([session.form]));
    if (!read.ok) throw new Error('not decoded');
    expect(canonicalize(read.questionnaire)).toBe(canonicalize(session.questionnaire));
  }, 60_000);

  it('says on the check sheet that a character is missing, and in the message about it', async () => {
    const { message } = await createPdf(named('Ivan', 'Петров'));
    expect(message.detail).toContainEqual(expect.stringContaining(REPLACED_NOTE));
    const text = (await linesOf(out.bytes)).join(' ');
    expect(text).toContain(`Familienname ${REPLACEMENT.repeat(6)}`);
    const [readable = '', sheet = ''] = text.split(' Prüfblatt ');
    expect(readable).not.toContain(REPLACED_NOTE);
    expect(sheet).toContain(REPLACED_NOTE);
    expect(sheet).toContain('Die genauen Angaben stehen auf den Datenseiten');

    const { message: other } = await createPdf(completeSofortmeldung());
    expect(other.detail?.join(' ')).not.toContain('Schriftzeichen');
  }, 60_000);
});

describe('the Erfassungsblatt', () => {
  const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
  const parsed = parseExportMappings(structuredClone(mappingsRaw));
  const mapping = parsed.ok ? parsed.mappings[0] : undefined;

  it.each([
    ['Nguyễn', false],
    ['Петров', true],
  ])(
    'with „%s“: a note on a missing character: %s',
    async (name, missing) => {
      if (!mapping) throw new Error('fixture mapping does not decode');
      const { questionnaire } = completeSofortmeldung();
      const result = buildLugImport(questionnaire, form.definition, mapping, { inputs: {} });
      const message = await createSheetPdf({
        questionnaire,
        definition: form.definition,
        mapping,
        result: {
          ...result,
          sheet: [{ mask: 'Person', field: 'Familienname', value: name }],
        } as typeof result,
        inputs: [],
        mandant: '123',
      });
      expect(message.tone).toBe('success');
      const text = (await linesOf(out.bytes)).join(' ');
      expect(text).toContain(`Familienname ${missing ? REPLACEMENT.repeat(6) : name}`);
      expect(text.includes(REPLACED_NOTE)).toBe(missing);
      expect((message.detail ?? []).join(' ').includes(REPLACED_NOTE)).toBe(missing);
    },
    60_000,
  );
});
