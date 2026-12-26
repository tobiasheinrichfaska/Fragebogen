// The manual tests, which the test page shows (Tobias 2026-11-01): every file must stay readable,
// every case keeps its steps and expectations.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  blocksOf,
  inlineMarkdown,
  parseManualTests,
  stepsOf,
  testAreaOf,
  testEnvironment,
  textsOf,
} from '../../src/logic/manualTests';

const DIR = join(__dirname, '..', '..', 'manual_tests');
const files = readdirSync(DIR)
  .filter((name) => /^\d\d_.+\.md$/.test(name))
  .map((name) => parseManualTests(readFileSync(join(DIR, name), 'utf8'), name));

const SAMPLE = [
  '# 02 – Ausfüllen (Interview)',
  '',
  '**Umgebung:** Vorschau, fiktive Daten.',
  '',
  '```powershell',
  'Get-FileHash datei.pdf',
  '```',
  '',
  '---',
  '',
  '## MT-13: Hinweise und „Vorerst überspringen“ (Person)',
  '',
  '**Voraussetzungen:** MT-10.',
  '',
  '**Schritte:**',
  '',
  '1. Klicken Sie auf **„Ich bin: Beschäftigte Person“**.',
  '2. Beantworten Sie die Fragen. Bei der **Versicherungsnummer** klicken Sie',
  '   **„Vorerst überspringen“**.',
  '',
  '**Erwartet:**',
  '',
  '- Nach „Vorerst überspringen“ springt das Interview weiter.',
  '- _Nicht offensichtlich:_ Der Knopf fehlt bei einer vorbelegten',
  '  Antwort.',
  '',
  '---',
  '',
  '## L-01: Übergabe mit eigener Lohnart',
  '',
  '**Schritte:**',
  '',
  '1. Erste Zeile.',
].join('\r\n');

describe('parseManualTests', () => {
  const parsed = parseManualTests(SAMPLE, '02_ausfuellen.md');

  it('names the area without its number and keeps the intro', () => {
    expect(parsed.area).toBe('Ausfüllen (Interview)');
    expect(parsed.intro).toEqual([
      { kind: 'text', text: '**Umgebung:** Vorschau, fiktive Daten.' },
      { kind: 'code', text: 'Get-FileHash datei.pdf' },
    ]);
  });

  it('splits a case into its labelled parts; indented lines continue a list item', () => {
    expect(parsed.cases.map((c) => c.id)).toEqual(['MT-13', 'L-01']);
    expect(parsed.cases[0]).toEqual({
      id: 'MT-13',
      title: 'Hinweise und „Vorerst überspringen“ (Person)',
      parts: [
        { label: 'Voraussetzungen', blocks: [{ kind: 'text', text: 'MT-10.' }] },
        {
          label: 'Schritte',
          blocks: [
            {
              kind: 'list',
              ordered: true,
              items: [
                'Klicken Sie auf **„Ich bin: Beschäftigte Person“**.',
                'Beantworten Sie die Fragen. Bei der **Versicherungsnummer** klicken Sie **„Vorerst überspringen“**.',
              ],
            },
          ],
        },
        {
          label: 'Erwartet',
          blocks: [
            {
              kind: 'list',
              ordered: false,
              items: [
                'Nach „Vorerst überspringen“ springt das Interview weiter.',
                '_Nicht offensichtlich:_ Der Knopf fehlt bei einer vorbelegten Antwort.',
              ],
            },
          ],
        },
      ],
    });
  });

  it('starts a new list when the kind changes and keeps paragraphs apart', () => {
    expect(blocksOf(['Text eins', 'weiter', '', '1. a', '- b', 'Text zwei'])).toEqual([
      { kind: 'text', text: 'Text eins weiter' },
      { kind: 'list', ordered: true, items: ['a'] },
      { kind: 'list', ordered: false, items: ['b'] },
      { kind: 'text', text: 'Text zwei' },
    ]);
  });
});

describe('expectations at the steps (Tobias 2026-11-06)', () => {
  const blocks = blocksOf([
    '1. Bei der Gläubiger-ID `DE97ZZZ09999999999` eingeben und **„Weiter“**.',
    '   - **Danach:** Ein Fehler erscheint',
    '     (Prüfziffer falsch).',
    '2. **„Kopieren“** klicken und den Link',
    '   in einem neuen Tab öffnen.',
    '   - **Danach:** „Link kopiert.“',
    '   - **Danach:** Der Fragebogen öffnet sich.',
    '3. Ohne Erwartung.',
    '',
    '- Ein Punkt',
    '  - eingerückt bleibt im Punkt',
  ]);

  it('hangs what a step brings right under it', () => {
    expect(blocks[0]).toEqual({
      kind: 'list',
      ordered: true,
      items: [
        'Bei der Gläubiger-ID `DE97ZZZ09999999999` eingeben und **„Weiter“**.',
        '**„Kopieren“** klicken und den Link in einem neuen Tab öffnen.',
        'Ohne Erwartung.',
      ],
      notes: [
        ['Ein Fehler erscheint (Prüfziffer falsch).'],
        ['„Link kopiert.“', 'Der Fragebogen öffnet sich.'],
        [],
      ],
    });
  });

  it('leaves lists without expectations and bullet lists as they were', () => {
    expect(blocks[1]).toEqual({
      kind: 'list',
      ordered: false,
      items: ['Ein Punkt - eingerückt bleibt im Punkt'],
    });
    expect(blocksOf(['1. Eins', '2. Zwei'])).toEqual([
      { kind: 'list', ordered: true, items: ['Eins', 'Zwei'] },
    ]);
  });

  it('reads every text of a step, the expectations after it', () => {
    const first = blocks[0];
    if (!first) throw new Error('no block');
    expect(textsOf(first)).toEqual([
      'Bei der Gläubiger-ID `DE97ZZZ09999999999` eingeben und **„Weiter“**.',
      'Ein Fehler erscheint (Prüfziffer falsch).',
      '**„Kopieren“** klicken und den Link in einem neuen Tab öffnen.',
      '„Link kopiert.“',
      'Der Fragebogen öffnet sich.',
      'Ohne Erwartung.',
    ]);
  });

  it('tells a value to copy from one to type by hand', () => {
    expect(inlineMarkdown('Datum <kbd>0211</kbd> tippen, Ort `Musterstadt`')).toEqual([
      { kind: 'text', text: 'Datum ' },
      { kind: 'kbd', text: '0211' },
      { kind: 'text', text: ' tippen, Ort ' },
      { kind: 'code', text: 'Musterstadt' },
    ]);
  });
});

describe('manual_tests/ as the catalogue', () => {
  const cases = files.flatMap((file) => file.cases);
  const byId = (id: string) => {
    const found = cases.find((c) => c.id === id);
    if (!found) throw new Error(`${id} missing`);
    return found;
  };

  // Since 2026-11-08 only what needs a person or a real device stays a manual test; the rest runs
  // in tests/e2e/handtests/ (Tobias: "reduziere die Handtests auf die Dinge, die wir nicht mit
  // virtuellen Browsern abbilden können").
  it('reads every case of every file, each id once', () => {
    expect(cases.length).toBeGreaterThanOrEqual(20);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(files.every((file) => file.area !== '')).toBe(true);
  });

  it('finds steps and expectations in every case', () => {
    const atSteps = (c: (typeof cases)[number]) =>
      c.parts.some((part) => part.blocks.some((block) => block.kind === 'list' && block.notes));
    const incomplete = cases
      .filter((c) => {
        const labels = c.parts.map((part) => part.label);
        return !labels.includes('Schritte') || (!labels.includes('Erwartet') && !atSteps(c));
      })
      .map((c) => c.id);
    expect(incomplete).toEqual([]);
  });

  // Tobias 2026-11-06 (second report): a note to watch for before a step did not help — a wrong
  // input is a step of its own with the error as its result, the right input the next step.
  it('has no note before a step, only results after it', () => {
    const raw = readdirSync(DIR)
      .filter((name) => /^\d\d_.+\.md$/.test(name))
      .flatMap((name) =>
        readFileSync(join(DIR, name), 'utf8')
          .split(/\r?\n/)
          .flatMap((line, i) => (/Achten Sie gleich auf/.test(line) ? [`${name}:${i + 1}`] : [])),
      );
    expect(raw).toEqual([]);
  });

  // Tobias 2026-11-06: what a step brings stands at that step, not in a list further down.
  it('keeps no expectation of a numbered step apart from it', () => {
    const apart = cases.flatMap((c) =>
      c.parts
        .filter((part) => part.label === 'Erwartet')
        .flatMap((part) => part.blocks.flatMap(textsOf))
        .filter((text) => /^(?:_[^_]+_\s*)?Schritte? \d/.test(text))
        .map((text) => `${c.id}: ${text.slice(0, 40)}`),
    );
    expect(apart).toEqual([]);
  });

  // „PDF erstellen“ first asks „Mit Kennwort schützen?“ (2026-11-13); a test that presses it names the
  // answer, or the tester waits for a download that does not come (audit 2026-12-26).
  it('answers the question about the password wherever a test makes the PDF', () => {
    const pressed = cases.filter((c) =>
      c.parts
        .filter((part) => part.label === 'Einstieg' || part.label === 'Schritte')
        .flatMap((part) => part.blocks)
        .flatMap((block) => (block.kind === 'list' ? block.items : textsOf(block)))
        .some((text) => text.includes('„PDF erstellen“')),
    );
    expect(pressed.length).toBeGreaterThan(8);
    const silent = pressed.filter((c) => {
      const texts = c.parts.flatMap((part) => part.blocks.flatMap(textsOf));
      return !texts.some((text) => /\*\*„(?:Ohne Kennwort|Mit Kennwort schützen)“\*\*/.test(text));
    });
    expect(silent.map((c) => c.id)).toEqual([]);
  });

  // Tobias 2026-11-01 (first test report): tests that cannot run in the hosted test area say so.
  it('marks the tests that cannot run in the test area, with the reason', () => {
    const notOffered = cases.filter((c) => !testAreaOf(c).offered).map((c) => c.id);
    expect(notOffered).toEqual(['MT-01', 'MT-82', 'MT-83', 'MT-84']);
    expect(testAreaOf(byId('MT-01')).note).toContain('heruntergeladenen Datei');
    expect(testAreaOf(byId('MT-03'))).toEqual({ offered: true });
  });

  it('tells where a test starts', () => {
    expect(testEnvironment(byId('MT-03'))).toEqual({ kind: 'home' });
    expect(testEnvironment(byId('MT-30'))).toMatchObject({
      kind: 'start',
      id: 'sofortmeldung-vollstaendig',
    });
  });

  // Tobias 2026-11-07: "sorge dafür, dass kein Test einen anderen Test vorneweg braucht oder
  // erwartet. Jeder Test startet mit seiner eigenen Umgebung."
  it('lets no test need another one first', () => {
    const named = cases.flatMap((c) =>
      c.parts
        .filter((part) => part.label === 'Einstieg' || part.label === 'Voraussetzungen')
        .flatMap((part) => part.blocks.flatMap(textsOf))
        .flatMap((text) => inlineMarkdown(text))
        .filter((token) => token.kind === 'ref' && token.id !== c.id)
        .map((token) => `${c.id} ${token.text}`),
    );
    expect(named).toEqual([]);
    const after = cases.flatMap((c) =>
      c.parts
        .flatMap((part) => part.blocks.flatMap(textsOf))
        .filter((text) => /\b(?:nach|aus|wie(?: in)?|spielen)\s+(?:MT|L)-\d/i.test(text))
        .map((text) => `${c.id}: ${text.slice(0, 60)}`),
    );
    expect(after).toEqual([]);
  });

  // Tobias 2026-11-01: "sollte die Anleitung beginnen mit: Sie starten einen neuen Fragebogen …".
  it('starts every test of the test area with its entry, right under the heading', () => {
    const withoutEntry = cases
      .filter((c) => testAreaOf(c).offered && c.parts[0]?.label !== 'Einstieg')
      .map((c) => c.id);
    expect(withoutEntry).toEqual([]);
    const mt81 = byId('MT-81').parts[0]?.blocks[0];
    expect(mt81?.kind === 'text' && mt81.text).toContain(
      'einen neuen Fragebogen „Personalfragebogen: Angaben für die Lohnabrechnung“',
    );
  });

  // The report names a failed step by its number (Testumgebung docs/testbericht.md, 2026-11-15):
  // one numbered list under „Schritte“, at most 99 steps, so the numbers are the printed ones.
  it('numbers the steps of every test in one list, as the report names them', () => {
    for (const c of cases) {
      const lists = c.parts
        .filter((part) => part.label === 'Schritte')
        .flatMap((part) => part.blocks)
        .filter((block) => block.kind === 'list' && block.ordered);
      expect(lists.length, c.id).toBe(1);
      expect(stepsOf(c).length, c.id).toBeGreaterThan(0);
      expect(stepsOf(c).length, c.id).toBeLessThanOrEqual(99);
    }
    expect(stepsOf(byId('MT-81'))[0]).toBe(
      'Bei der Steuer-Identifikationsnummer auf „Wo finde ich das?“ tippen.',
    );
  });

  // Every offered test names where it begins: a start link or the start page (Tobias 2026-11-07).
  it('knows the environment of every test the test area offers', () => {
    const offered = cases.filter((c) => testAreaOf(c).offered);
    const kinds = offered.map((c) => testEnvironment(c).kind);
    expect(kinds.filter((k) => k === 'start').length).toBeGreaterThanOrEqual(10);
    expect(kinds.filter((k) => k === 'home').length).toBeGreaterThanOrEqual(2);
    // The rest begins elsewhere; a test listed here lost its start link or names its entry oddly.
    expect(offered.filter((c) => testEnvironment(c).kind === 'elsewhere').map((c) => c.id)).toEqual(
      ['MT-80', 'MT-85', 'MT-135'],
    );
  });
});

describe('testEnvironment', () => {
  const caseWith = (entry?: string) =>
    parseManualTests(
      ['# 01 – Start', '', '## MT-90: Probe', '', ...(entry ? [`**Einstieg:** ${entry}`, ''] : [])]
        .concat(['**Schritte:**', '', '1. Klicken.'])
        .join('\n'),
      '01_start.md',
    ).cases[0] ?? { id: '', title: '', parts: [] };

  it('takes the first start link of the entry', () => {
    expect(
      testEnvironment(
        caseWith(
          'Direkt nach MT-21 – oder schneller: [Zum Unterschreiben öffnen](start:sofortmeldung-fertig) oder [anders](start:anders)',
        ),
      ),
    ).toEqual({ kind: 'start', id: 'sofortmeldung-fertig', text: 'Zum Unterschreiben öffnen' });
  });

  it('starts on the start page when the entry says so, or when there is no entry', () => {
    expect(
      testEnvironment(caseWith('Startseite der App (im Testbereich: „App neu starten“).')),
    ).toEqual({ kind: 'home' });
    expect(testEnvironment(caseWith())).toEqual({ kind: 'home' });
  });

  it('leaves the app as it is for an entry elsewhere', () => {
    expect(testEnvironment(caseWith('Direkt nach **MT-68** (Schritt 3 erledigt).'))).toEqual({
      kind: 'elsewhere',
      text: 'Direkt nach MT-68 (Schritt 3 erledigt).',
    });
  });
});

describe('inlineMarkdown', () => {
  it('makes references to other tests clickable tokens', () => {
    expect(inlineMarkdown('wie MT-68, danach L-01; nicht MTX-1')).toEqual([
      { kind: 'text', text: 'wie ' },
      { kind: 'ref', text: 'MT-68', id: 'MT-68' },
      { kind: 'text', text: ', danach ' },
      { kind: 'ref', text: 'L-01', id: 'L-01' },
      { kind: 'text', text: '; nicht MTX-1' },
    ]);
    expect(inlineMarkdown('**MT-10** bestanden')[0]).toEqual({ kind: 'strong', text: 'MT-10' });
  });

  it('splits bold, code, italics and https links', () => {
    expect(
      inlineMarkdown(
        'Tippen **„Weiter“**, dann `npm run build`; _nicht offensichtlich:_ siehe [Hilfe](https://example.org/a).',
      ),
    ).toEqual([
      { kind: 'text', text: 'Tippen ' },
      { kind: 'strong', text: '„Weiter“' },
      { kind: 'text', text: ', dann ' },
      { kind: 'code', text: 'npm run build' },
      { kind: 'text', text: '; ' },
      { kind: 'em', text: 'nicht offensichtlich:' },
      { kind: 'text', text: ' siehe ' },
      { kind: 'link', text: 'Hilfe', href: 'https://example.org/a' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('keeps only the text of a link into the repository and of words with underscores', () => {
    expect(inlineMarkdown('siehe [`deploy/README.md`](../deploy/README.md)')).toEqual([
      { kind: 'text', text: 'siehe ' },
      { kind: 'text', text: 'deploy/README.md' },
    ]);
    expect(inlineMarkdown('Datei export_local_json')).toEqual([
      { kind: 'text', text: 'Datei export_local_json' },
    ]);
  });
});
