// What the import reports (ui/pdfActions.ts): verified package, altered part, form only in the
// file, QR codes from several photos. Fictitious data.
import {
  fromPackageText,
  fromQr,
  fromResumeText,
  openAnyFile,
  openPdfOrImage,
} from '../../src/ui/pdfActions';
import { buildPackage, packageText } from '../../src/logic/dataPackage';
import { DATA_LINES_MESSAGES, encodeDataLines, MAX_PACKAGE_BYTES } from '../../src/logic/dataPages';
import type * as PdfReader from '../../src/io/pdfReader';
import { registryOf } from '../../src/logic/formRegistry';
import { addToInbox, EMPTY_INBOX, mergeInbox, withKanzleiReceipts } from '../../src/logic/kanzlei';
import { printOutOf, qrPayloads } from '../../src/logic/qrParts';
import { latestSealed } from '../../src/logic/questionnaire';
import { resumeArrivals, resumePackageText, resumeRecord } from '../../src/logic/resume';
import {
  acknowledge,
  answer,
  enterRole,
  seal,
  type Arrival,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { note, NONCE_PERSON, STROKES } from '../support/sample';
import {
  completeSofortmeldung,
  employerOnly,
  sofortmeldung,
} from '../support/sofortmeldungSession';

// What a PDF holds, for `openPdfOrImage`: the reader itself is checked in pdf.test.ts.
const pdf = vi.hoisted(() => ({
  lines: [] as string[],
  codes: [] as Uint8Array[],
  pages: 1,
  undecoded: [] as number[],
  failure: undefined as Error | undefined,
}));
vi.mock('../../src/io/pdfReader', async (original) => ({
  ...(await original<typeof PdfReader>()),
  readPdfText: () =>
    pdf.failure
      ? Promise.reject(pdf.failure)
      : Promise.resolve({ lines: pdf.lines, pages: pdf.pages }),
  imageFileToRgba: () => Promise.reject(pdf.failure ?? new Error('not a picture')),
  renderPdfPages: () => Promise.resolve({ results: [pdf.codes], undecoded: pdf.undecoded }),
}));

const ARRIVAL: Arrival = {
  local: '2026-10-30T12:00:00.000+01:00',
  utc: '2026-10-30T11:00:00.000Z',
  source: 'file',
  fileSha256: 'd'.repeat(64),
};
const published = registryOf([sofortmeldung]);

function text(): string {
  const s = completeSofortmeldung();
  return packageText(buildPackage(s.questionnaire, s.form));
}

describe('import report', () => {
  it('reports an unchanged questionnaire as checked, with the given notes', () => {
    const result = fromPackageText(text(), published, ARRIVAL, ['Geprüft wurden die Datenseiten.']);
    expect(result.kind).toBe('session');
    if (result.kind !== 'session') return;
    expect(result.message).toMatchObject({
      tone: 'success',
      text: 'Geprüft: Alle abgeschlossenen Teile sind unverändert seit ihrem Abschluss.',
      detail: ['Geprüft wurden die Datenseiten.'],
    });
    expect(result.session.dirty).toBe(false);
  });

  it('names a part changed after signing', () => {
    const raw = JSON.parse(text()) as {
      questionnaire: { parts: { person: { data: Record<string, unknown> }[] } };
    };
    const person = raw.questionnaire.parts.person[0];
    if (!person) throw new Error('no person part');
    person.data.vorname = 'Hans';
    const result = fromPackageText(JSON.stringify(raw), published, ARRIVAL, []);
    expect(result.kind).toBe('session');
    if (result.kind !== 'session') return;
    expect(result.message.tone).toBe('error');
    expect(result.message.text).toBe(
      'Geprüft: Mindestens ein Teil wurde nach dem Abschluss verändert.',
    );
    expect(result.message.detail?.join(' ')).toContain('Nach dem Abschluss geändert');
  });

  // Audit 2026-12-24: the headline blamed a sealed part although every part was unchanged.
  it('says that the parts are unchanged when only a receipt was altered', () => {
    const { form } = completeSofortmeldung();
    const inbox = [employerOnly(), completeSofortmeldung()].reduce(
      (all, { questionnaire }, i) =>
        addToInbox(all, {
          name: `teil${i}.pdf`,
          fileSha256: String(i).repeat(64),
          questionnaire,
          form,
          origin: 'published',
          received: { local: ARRIVAL.local, utc: ARRIVAL.utc, timeZone: 'Europe/Berlin' },
        }).inbox,
      EMPTY_INBOX,
    );
    const [group] = mergeInbox(inbox, published).groups;
    const merged = group && withKanzleiReceipts(group, inbox, '0.1.0')?.questionnaire;
    const receipt = merged?.receipts[0];
    if (!merged || !receipt) throw new Error('no merged questionnaire with a receipt');
    receipt.station = 'Andere Kanzlei';
    const result = fromPackageText(packageText(buildPackage(merged, form)), published, ARRIVAL, []);
    if (result.kind !== 'session') throw new Error(result.message.text);
    expect(result.altered).toBe(true);
    expect(result.message.tone).toBe('error');
    expect(result.message.text).toBe(
      'Geprüft: Die abgeschlossenen Teile sind unverändert, aber andere Angaben der Datei passen nicht dazu.',
    );
    expect(result.message.detail?.join(' ')).toContain('Der Zusammenführungsvermerk passt nicht');
  });

  // Audit 2026-12-24: such a link of 1,900 characters filled gigabytes when opened.
  it('stays short when a receipt repeats an endless station name for masses of parts', () => {
    const s = completeSofortmeldung();
    const receipt = {
      station: 'a'.repeat(10_000),
      receivedAtLocal: ARRIVAL.local,
      receivedAtUtc: ARRIVAL.utc,
      timeZone: 'Europe/Berlin',
      source: 'app' as const,
      fileName: 'datei.pdf',
      fileSha256: 'b'.repeat(64),
      parts: Array.from({ length: 500 }, () => ({ role: 'person', contentHash: 'c'.repeat(64) })),
      appVersion: '0.1.0',
    };
    const q = { ...s.questionnaire, receipts: [receipt] };
    const result = fromPackageText(packageText(buildPackage(q, s.form)), published, ARRIVAL, []);
    expect(result.kind).toBe('session');
    expect(result.message.detail?.at(-1)).toMatch(/^… und \d+ weitere$/);
    expect(result.message.detail?.join('').length).toBeLessThan(5_000);
  });

  it('warns when only the file carries the form', () => {
    const result = fromPackageText(text(), registryOf([]), ARRIVAL, []);
    expect(result.kind === 'session' && result.message.tone).toBe('warning');
    if (result.kind === 'session')
      expect(result.message.detail?.[0]).toContain('nicht veröffentlicht');
  });

  // Bug 2026-11-08 (MT-33 automated): a PDF saved again by another program or with an appended
  // update was reported in green — the clue was only a note and never coloured the message.
  it('warns when the PDF was changed by another program, with the clue', () => {
    const clue = 'Die PDF wurde mit einem anderen Programm neu gespeichert.';
    const result = fromPackageText(
      text(),
      published,
      ARRIVAL,
      ['Geprüft wurden die Datenseiten.'],
      [clue],
    );
    expect(result.kind === 'session' && result.message).toMatchObject({
      tone: 'warning',
      text: 'Geprüft: Alle abgeschlossenen Teile sind unverändert seit ihrem Abschluss.',
      detail: ['Geprüft wurden die Datenseiten.', clue],
    });
  });

  it('refuses something that is not a package', () => {
    expect(fromPackageText('{"format":"anders"}', published, ARRIVAL, []).kind).toBe('error');
    expect(fromPackageText('kein JSON', published, ARRIVAL, []).kind).toBe('error');
  });

  it('collects QR codes over several photos until all parts are there', () => {
    const t = text();
    const block = encodeDataLines(t, '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c');
    const parts = qrPayloads(
      block.compressed,
      '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c',
      block.sha256,
    );
    expect(parts.length).toBeGreaterThan(1);
    const first = fromQr(parts.slice(0, 1), published, ARRIVAL, 'nicht gefunden');
    expect(first.kind).toBe('partial');
    if (first.kind !== 'partial') return;
    expect(first.message.text).toContain(`1 von ${parts.length} gelesen`);
    const all = fromQr(
      [...first.collected, ...parts.slice(1)],
      published,
      ARRIVAL,
      'nicht gefunden',
    );
    expect(all.kind).toBe('session');
    if (all.kind === 'session')
      expect(all.message.detail?.[0]).toContain('QR-Codes eines Ausdrucks');
  });

  // Audit 2026-12-23: a code left over from a photo of another questionnaire made the app refuse a
  // complete scan as „verschiedene Fragebögen“ and drop its codes.
  describe('with a code left over from another questionnaire', () => {
    const codesOf = (s: Session) => {
      const id = s.questionnaire.questionnaireId;
      const block = encodeDataLines(packageText(buildPackage(s.questionnaire, s.form)), id);
      return qrPayloads(block.compressed, id, block.sha256);
    };
    const [scan, other] = [codesOf(completeSofortmeldung()), codesOf(employerOnly())];
    const left = other.slice(0, 1);
    const read = (payloads: Uint8Array[], earlier: Uint8Array[]) =>
      fromQr(payloads, published, ARRIVAL, 'nicht gefunden', earlier);

    // The Kanzlei station knows by it a spare photo of a print-out it has read (audit 2026-12-25).
    it('names the print-out a file belongs to, complete or not', () => {
      const [id] = scan.map(printOutOf);
      expect(id).toBeDefined();
      expect(read(scan.slice(0, 1), left)).toMatchObject({ kind: 'partial', printOut: id });
      expect(read(scan, left)).toMatchObject({ kind: 'session', printOut: id });
    });

    it('opens a complete scan and keeps the left-over code', () => {
      expect(read(scan, left)).toMatchObject({ kind: 'session', collected: left });
      expect(read(other.slice(1), left)).toMatchObject({ kind: 'session', collected: [] });
    });

    // Audit 2026-12-25: the first photo of the second print-out dropped the codes of the first one,
    // whose missing photo then started at the wrong count; read in turns, neither opened.
    it('collects the photos of two print-outs side by side', () => {
      const first = read(scan.slice(0, 1), left);
      expect(first).toMatchObject({ kind: 'partial', collected: [...left, ...scan.slice(0, 1)] });
      expect(first.message.text).toContain(`1 von ${scan.length} gelesen`);
      const second = read(other.slice(1), first.collected ?? []);
      expect(second).toMatchObject({ kind: 'session', collected: scan.slice(0, 1) });
      expect(read(scan.slice(1), second.collected ?? [])).toMatchObject({
        kind: 'session',
        collected: [],
      });
    });

    // Audit 2026-12-25: such a file got the count of the earlier photos, as if codes had been read
    // from it.
    it('says that a file holds no code, and keeps the codes read before', () => {
      const result = read([], left);
      expect(result).toMatchObject({ kind: 'error', message: { text: 'nicht gefunden' } });
      expect(result.message.detail).toEqual(['Die QR-Codes der bisherigen Fotos bleiben gemerkt.']);
      expect(result.collected).toBeUndefined();
    });

    it('still refuses a file that mixes questionnaires itself', () => {
      expect(read([...scan, ...left], left)).toMatchObject({
        kind: 'error',
        message: { text: expect.stringContaining('verschiedenen Fragebögen') as string },
      });
    });
  });

  it('says what was not found when a picture holds no code of this app', () => {
    expect(
      fromQr([new TextEncoder().encode('hallo')], published, ARRIVAL, 'nicht gefunden'),
    ).toMatchObject({
      kind: 'error',
      message: { text: 'nicht gefunden' },
    });
  });
});

// Audit 2026-12-24: a long scan with only some of the QR codes on the pages read asked for another
// photo without saying that the pages after the limit were never looked at.
describe('a PDF with more pages than are read', () => {
  const id = '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c';
  const block = encodeDataLines(text(), id);
  const page = [...block.header, ...block.lines];
  const codes = qrPayloads(block.compressed, id, block.sha256);
  const others = qrPayloads(block.compressed, id.replace('3f', '4f'), block.sha256);

  it.each<[string, string, string[], Uint8Array[]]>([
    ['the data pages', 'session', page, []],
    ['some of the data lines', 'error', page.slice(0, -1), []],
    ['all QR codes', 'session', [], codes],
    ['some of the QR codes', 'partial', [], codes.slice(1)],
    ['QR codes of two questionnaires', 'error', [], [...codes, ...others]],
    ['nothing of this app', 'error', [], []],
  ])('says so with %s', async (_, kind, lines, payloads) => {
    // The text of many more pages is read than are drawn for the codes (audit 2026-12-27).
    const drawn = payloads.length > 0 || lines.length === 0 || kind === 'error';
    Object.assign(pdf, { lines, codes: payloads, pages: 301 });
    const bytes = new Uint8Array(1);
    const file = new File([bytes], 'scan.pdf', { type: 'application/pdf' });
    const result = await openPdfOrImage(file, bytes, published, ARRIVAL, []);
    expect(result.kind).toBe(kind);
    expect(result.message.detail).toContain(
      `Gelesen wurden nur die ersten ${drawn ? 80 : 300} von 301 Seiten.`,
    );
  });
});

// Audit 2026-12-26: the reason stood there in English, as the browser, pdf.js or the decoder gave it.
describe('a file that cannot be read says why and what to do', () => {
  const failed = async (name: string, content: string, errorName?: string) => {
    if (errorName) {
      pdf.failure = Object.assign(new Error('The source image could not be decoded.'), {
        name: errorName,
      });
    }
    const bytes = Uint8Array.from(content, (char) => char.charCodeAt(0));
    const { result } = await openAnyFile(new File([bytes], name), published, []);
    expect(result.kind).toBe('error');
    return result.message;
  };
  afterEach(() => {
    pdf.failure = undefined;
  });
  const text = 'Die Datei lässt sich nicht lesen.';

  it.each([
    ['\0\0\0\x18ftypheic\0\0\0\0mif1heic', /^Das Foto ist im Format HEIC .*als JPEG speichern/],
    ['\0\0\0\x18ftypmif1\0\0\0\0mif1heix', /^Das Foto ist im Format HEIC /],
    ['\0\0\0\x18ftypavif\0\0\0\0mif1miaf', /^Die Datei ist kein Bild, das dieser Browser/],
    ['\0\0\0\x18ftypm', /^Die Datei ist kein Bild, das dieser Browser .*als JPEG/],
    ['', /^Die Datei ist kein Bild, das dieser Browser .*ursprüngliche PDF-Datei/],
  ])('a photo beginning %j', async (content, reason) => {
    const message = await failed('foto.heic', content, 'InvalidStateError');
    expect(message).toEqual({
      tone: 'error',
      text,
      detail: [expect.stringMatching(reason) as string],
    });
  });

  it('a damaged PDF', async () => {
    const message = await failed('kaputt.pdf', '%PDF-1.7', 'InvalidPDFException');
    expect(message).toMatchObject({ text, detail: [expect.stringContaining('beschädigt')] });
    expect(message.detail?.[0]).toContain('neu schicken lassen');
  });

  it.each(['{"name":"x","version":"1.0.0"}', '[1,2]', '"text"', 'null', '{"format":"anderes"}'])(
    'the JSON file of another program: %s',
    async (content) => {
      expect(await failed('fremd.json', content)).toEqual({
        tone: 'error',
        text: 'Die Daten der Datei passen nicht zum Format dieser App.',
        detail: [expect.stringMatching(/^Die Datei stammt wohl aus einem anderen Programm\./)],
      });
    },
  );

  it('an unexpected error is shown as it is', async () => {
    const message = await failed('kaputt.pdf', '%PDF-1.7', 'RangeError');
    expect(message.detail).toEqual(['RangeError: The source image could not be decoded.']);
  });
});

// Audit 2026-12-26: two PDFs joined into one file; only the last questionnaire was read.
it('refuses a PDF with the data pages of two questionnaires, whatever its QR codes say', async () => {
  const id = '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c';
  const own = encodeDataLines(text(), id);
  const other = encodeDataLines(text().replaceAll('Beispiel', 'Muster'), id.replace('3f', '4f'));
  const lines = [own, other].flatMap((block) => [...block.header, ...block.lines]);
  Object.assign(pdf, { lines, codes: qrPayloads(own.compressed, id, own.sha256), pages: 301 });
  const bytes = new Uint8Array(1);
  const file = new File([bytes], 'beide.pdf', { type: 'application/pdf' });
  expect(await openPdfOrImage(file, bytes, published, ARRIVAL, [])).toEqual({
    kind: 'error',
    message: {
      tone: 'error',
      text: DATA_LINES_MESSAGES.mixed,
      detail: ['Gelesen wurden nur die ersten 300 von 301 Seiten.'],
    },
  });
});

// Audit 2026-12-26: a black-and-white scan was answered with „Bitte die Originaldatei verwenden, keinen
// Ausdruck oder Scan – oder die QR-Codes einlesen“ — just what the person had done.
describe('a scan with a picture the app cannot read', () => {
  const id = '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c';
  const block = encodeDataLines(text(), id);
  const codes = qrPayloads(block.compressed, id, block.sha256);
  const read = (payloads: Uint8Array[], lines: string[] = []) => {
    Object.assign(pdf, { lines, codes: payloads, pages: 2, undecoded: [2] });
    const bytes = new Uint8Array(1);
    const file = new File([bytes], 'scan.pdf', { type: 'application/pdf' });
    return openPdfOrImage(file, bytes, published, ARRIVAL, []);
  };
  afterEach(() => {
    pdf.undecoded = [];
  });
  const named = expect.stringMatching(
    /^Die App kann das Bild auf Seite 2 dieser PDF nicht lesen\. Das liegt am Bildformat/,
  ) as string;

  it('names the picture and the way out instead of asking for the QR codes', async () => {
    expect(await read([])).toMatchObject({ kind: 'error', message: { text: named } });
  });

  it('says so too where codes or data lines are missing', async () => {
    const some = await read(codes.slice(1));
    expect(some).toMatchObject({ kind: 'partial', collected: codes.slice(1) });
    expect(some.message.detail).toContainEqual(named);
    const garbled = await read([], block.header);
    expect(garbled.message.text).toBe(DATA_LINES_MESSAGES.badLines);
    expect(garbled.message.detail).toContainEqual(named);
  });

  it('says nothing where every code was found', async () => {
    const result = await read(codes);
    expect(result.kind).toBe('session');
    expect(result.message.detail).not.toContainEqual(named);
  });
});

// Audit 2026-12-25: a scanner that adds recognised text makes the header of the data pages readable
// but not their lines; the scan was refused without a look at its QR codes.
describe('a scan with recognised text', () => {
  const id = '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f9a0b1c';
  const block = encodeDataLines(text(), id);
  const garbled = [...block.header, ...block.lines.map((line) => line.replace(/[0O]/g, 'o'))];
  const codes = qrPayloads(block.compressed, id, block.sha256);
  const read = (payloads: Uint8Array[], collected: Uint8Array[] = []) => {
    Object.assign(pdf, { lines: garbled, codes: payloads, pages: 1 });
    const bytes = new Uint8Array(1);
    const file = new File([bytes], 'scan.pdf', { type: 'application/pdf' });
    return openPdfOrImage(file, bytes, published, ARRIVAL, collected);
  };

  it('is read from its QR codes and says that the data lines were not readable', async () => {
    const result = await read(codes);
    expect(result.kind).toBe('session');
    expect(result.message.detail).toContain(
      'Die Datenzeilen dieser PDF waren nicht lesbar; gelesen wurden ihre QR-Codes.',
    );
    expect((await read(codes.slice(1), codes.slice(0, 1))).kind).toBe('session');
  });

  it('is refused for its data lines when it holds no QR code of this app', async () => {
    const result = await read([], codes.slice(0, 1));
    expect(result).toMatchObject({
      kind: 'error',
      message: { text: DATA_LINES_MESSAGES.badLines },
    });
    expect(result.collected).toBeUndefined();
  });
});

// Audit 2026-11-14 (X5): a photo was decoded at full size before it was scaled down, so a small
// file claiming 30,000 × 30,000 pixels (about 3.6 GB to decode) could take the tab down.
describe('a photo that claims a huge picture', () => {
  const pngHeader = (width: number, height: number) => {
    const bytes = new Uint8Array(33);
    bytes.set([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
    ]);
    const view = new DataView(bytes.buffer);
    view.setUint32(16, width);
    view.setUint32(20, height);
    return bytes;
  };

  it('is refused by its header, before anything decodes it', async () => {
    const bytes = pngHeader(30000, 30000);
    const file = new File([bytes], 'foto.png', { type: 'image/png' });
    const result = await openPdfOrImage(file, bytes, published, ARRIVAL, []);
    expect(result).toEqual({
      kind: 'error',
      message: {
        tone: 'error',
        text: 'Das Bild ist mit 30.000 × 30.000 Pixeln zu groß zum Lesen (höchstens 100 Megapixel). Bitte ein Foto in normaler Auflösung oder einen Scan mit höchstens 600 dpi verwenden.',
      },
    });
  });
});

// Audit 2026-12-24: a crafted chain of conditions overflowed the stack of the form check; only the
// PDF branch caught it, so opening such a .json file showed no message at all.
describe('a .json file whose reading fails unexpectedly', () => {
  type Raw = { definition: { sections: { fields: Record<string, unknown>[] }[] } };
  const opened = async (raw: string, registry = published) =>
    (await openAnyFile(new File([raw], 'zwischenstand.json'), registry, [])).result;

  it('is reported as unreadable', async () => {
    // No file is known that gets this far since a form has a limit of fields; it must not be a blank
    // page all the same.
    const failing = {
      ...published,
      byHash: () => {
        throw new RangeError('Maximum call stack size exceeded');
      },
    };
    expect(await opened(text(), failing)).toEqual({
      kind: 'error',
      message: {
        tone: 'error',
        text: 'Die Datei lässt sich nicht lesen.',
        detail: ['RangeError: Maximum call stack size exceeded'],
      },
    });
  });

  it('is refused by its size where thousands of fields depend on each other', async () => {
    const raw = JSON.parse(text()) as Raw;
    const count = 14000;
    raw.definition.sections[0]?.fields.push(
      ...Array.from({ length: count }, (_, i) => ({
        id: `k${i}`,
        role: 'person',
        type: 'boolean',
        label: 'K',
        required: false,
        purpose: 'K',
        ...(i + 1 < count ? { showIf: { field: `k${i + 1}`, equals: true } } : {}),
      })),
    );
    expect(await opened(JSON.stringify(raw))).toMatchObject({
      kind: 'error',
      message: {
        text: 'Die Daten der Datei passen nicht zum Format dieser App.',
        detail: ['$.definition.sections: 14023 fields, at most 1000'],
      },
    });
  });
});

// Audit 2026-12-24: data pages, QR codes and links stop at this size, an interim file did not.
describe('a .json file larger than any package', () => {
  it('is refused before its content is read', async () => {
    const padded = (size: number) => {
      const own = text();
      return new File(
        [own + ' '.repeat(size - new TextEncoder().encode(own).length)],
        'zwischenstand.json',
      );
    };
    const { result } = await openAnyFile(padded(MAX_PACKAGE_BYTES + 1), published, []);
    expect(result).toEqual({
      kind: 'error',
      message: {
        tone: 'error',
        text: 'Die Datei ist ungewöhnlich groß und wird nicht gelesen.',
      },
    });
    const { result: atLimit } = await openAnyFile(padded(MAX_PACKAGE_BYTES), published, []);
    expect(atLimit.kind).toBe('session');
  });
});

// Audit 2026-12-23: the arrival of the continued questionnaire carried a UTC time as local time, so
// the seal of the next part was refused („Ein Eingangsvermerk ist ungültig.“).
describe('an interrupted questionnaire continued', () => {
  const must = (result: SessionResult): Session => {
    if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
    return result.session;
  };
  const continued = (kept: Session): Session => {
    const record = resumeRecord({
      title: kept.form.definition.title,
      definitionHash: kept.form.definitionHash,
      questionnaire: kept.questionnaire,
      arrivals: kept.arrivals,
      savedAt: '2026-10-30T07:40:00.000Z',
    });
    const packed = resumePackageText(record, (hash) => published.byHash(hash)?.definition);
    const opened = fromResumeText(packed ?? '', published, resumeArrivals(record));
    if (opened.kind !== 'session') throw new Error(opened.message.text);
    return opened.session;
  };
  const signedByPerson = (session: Session): SessionResult => {
    let s = must(enterRole(session, 'person'));
    for (const [id, raw] of Object.entries({
      familienname: 'Musterfrau',
      vorname: 'Erika',
      geburtsdatum: '17.05.1990',
      geburtsort: 'Musterstadt',
      geburtsland: 'Deutschland',
      geschlecht: 'weiblich',
      staatsangehoerigkeit: 'deutsch',
      strasse: 'Musterweg 1',
      postleitzahl: '12345',
      wohnort: 'Musterstadt',
    })) {
      s = must(answer(s, id, raw));
    }
    s = acknowledge(acknowledge(s, 'datenschutz', true), 'mitfuehrungspflicht', true);
    const at = { local: '2026-10-30T13:00:00.000+01:00', utc: '2026-10-30T12:00:00.000Z' };
    return seal(s, {
      nonce: NONCE_PERSON,
      systemNote: note(at.local, at.utc, ['touch']),
      signature: { method: 'drawn', strokes: STROKES },
      now: at,
    });
  };
  const received = (session: Session) =>
    latestSealed(session.questionnaire, 'person')?.seal?.payload.receivedParts;

  it('lets the next role sign when another part is sealed already', () => {
    const sealed = signedByPerson(continued(employerOnly()));
    expect(sealed.ok ? [] : [sealed.message, ...sealed.detail]).toEqual([]);
  });

  // Audit 2026-12-24: after "Fortsetzen" the seal said "same-device" at the time of continuing.
  it('seals the same receipt of the other part as without the interruption', () => {
    const s = employerOnly();
    const file = packageText(buildPackage(s.questionnaire, s.form));
    const opened = fromPackageText(file, published, ARRIVAL, []);
    if (opened.kind !== 'session') throw new Error(opened.message.text);
    const straight = received(must(signedByPerson(opened.session)));
    expect(straight).toMatchObject([
      { role: 'arbeitgeber', source: 'file', fileSha256: ARRIVAL.fileSha256 },
    ]);
    expect(received(must(signedByPerson(continued(opened.session))))).toEqual(straight);
  });
});
