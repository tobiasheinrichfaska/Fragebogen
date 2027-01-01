// The common cases of the Personalfragebogen (Tobias 2026-12-25; from 1.4.0 on, tested in the newest
// version, svRegeln.ts): whatever is none of them carries
// „Seltene Fallkonstellation – prüfen“ above its proposals — at the Kanzlei, on the check sheet of the PDF
// and in the hand-over; the proposals stay as they are. Fictitious persons. Which cases are common and
// which are rare: tests/faelle/personalfragebogen/haeufige-faelle.json and seltene-faelle.json.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readPdfText, type PdfJsLike } from '../../src/io/pdfReader';
import { writeQuestionnairePdf } from '../../src/io/pdfWriter';
import { derive, isRareCase, RARE_CASE } from '../../src/logic/derivations';
import { fieldsById } from '../../src/logic/form';
import { parseExportMappings } from '../../src/logic/exportMapping';
import { parseFormDefinition } from '../../src/logic/formDefinition';
import { registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import { addToInbox, EMPTY_INBOX } from '../../src/logic/kanzlei';
import { buildLugImport } from '../../src/logic/lugImport';
import { mergeSources } from '../../src/logic/merge';
import type { FormDefinition, Questionnaire } from '../../src/logic/model';
import { buildStartPoint, isFormStart, parseStartPoint } from '../../src/logic/startPoints';
import { KanzleiScreen } from '../../src/ui/KanzleiScreen';
import mappingsRaw from '../fixtures/export/beispiel.json';
import { formVersion, readJson } from '../support/formFiles';
import { note, QUESTIONNAIRE_ID } from '../support/sample';
import type { Answers } from '../support/svCase';
import { EXAMPLES } from '../support/svExamples';
import { employer, form, person, selfEmployed, withBoth } from '../support/svRegeln';
import { variantName, variantsOf } from '../support/svVarianten';

const rareOf = (q: Questionnaire, of: RegisteredForm = form) =>
  isRareCase(q, of.definition, derive(q, of.definition));
const rare = (p: Answers, a: Answers, of: RegisteredForm = form) => rareOf(withBoth(p, a, of), of);

describe('the mark', () => {
  it('needs the key: the versions 1.0.0 to 1.3.0 mark nothing', () => {
    for (const version of ['1.0.0', '1.1.0', '1.2.0', '1.3.0']) {
      const of = formVersion('personalfragebogen', version);
      expect(of.definition.commonCases).toBeUndefined();
      // 1.0.0 did not ask for the occasion yet.
      const answers = Object.entries(employer()).filter(
        ([id]) => id !== 'agAnlass' || version !== '1.0.0',
      );
      expect(rare(person(selfEmployed), Object.fromEntries(answers), of)).toBe(false);
    }
  });

  it('stands only above complete proposals and changes none of them', () => {
    const without = structuredClone(form.definition) as FormDefinition;
    delete without.commonCases;
    const q = withBoth(person(selfEmployed), employer(), form);
    expect(derive(q, form.definition)).toEqual(derive(q, without));
    const missing: Questionnaire = { ...q, parts: { person: q.parts.person ?? [] } };
    expect(rareOf(missing)).toBe(false);
  });
});

describe('where the mark stands', () => {
  const NOW = { local: '2026-11-03T10:00:00.000+01:00', utc: '2026-11-03T09:00:00.000Z' };
  /** The complete questionnaire of the test area in the version of svRegeln.ts, both parts sealed. */
  const sealed = (more: Answers = {}): Questionnaire => {
    const file = join(
      __dirname,
      '../../manual_tests/startpunkte/personalfragebogen-vollstaendig.json',
    );
    const parsed = parseStartPoint(readJson(file));
    if (!parsed.ok || !isFormStart(parsed.point)) throw new Error('start point');
    const [own, ...others] = parsed.point.parts;
    if (!own) throw new Error('start point');
    // The start point answers the questions of the draft too; this version asks fewer.
    const asked = fieldsById(form.definition);
    const answers = Object.fromEntries(
      Object.entries({ ...own.answers, ...more }).filter(([id]) => asked.has(id)),
    );
    const parts = [{ ...own, answers }, ...others];
    const built = buildStartPoint({ ...parsed.point, parts } as typeof parsed.point, form, {
      questionnaireId: QUESTIONNAIRE_ID,
      nonce: () => '0123456789abcdef0123456789abcdef',
      now: NOW,
      systemNote: note(NOW.local, NOW.utc, ['keyboard']),
    });
    if (!built.ok) throw new Error(built.problems.join('\n'));
    return built.session.questionnaire;
  };
  const COMMON = sealed();
  const RARE = sealed({ versorgungswerk: 'offen', versorgungswerkName: 'Versorgungswerk Muster' });
  const registry = registryOf([form]);
  afterEach(() => vi.unstubAllGlobals());
  const once = (text: string) => text.split(RARE_CASE).length - 1;

  it('at the Kanzlei, once above the proposals', () => {
    const [group] = mergeSources([{ questionnaire: RARE, fileSha256: 'a'.repeat(64) }], {
      registry,
    }).groups;
    expect(group?.rareCase).toBe(true);
    const shown = (questionnaire: Questionnaire) => {
      const { inbox } = addToInbox(EMPTY_INBOX, {
        name: 'Personalfragebogen.pdf',
        fileSha256: 'a'.repeat(64),
        questionnaire,
        form,
        origin: 'published',
        received: { ...NOW, timeZone: 'Europe/Berlin' },
      });
      return renderToStaticMarkup(
        createElement(KanzleiScreen, {
          registry,
          initialInbox: inbox,
          onFilled: () => undefined,
          onLinkTyped: () => undefined,
          onBack: () => undefined,
        }),
      );
    };
    vi.stubGlobal('location', new URL('https://fragebogen.example/'));
    const screen = shown(RARE);
    expect(once(screen)).toBe(1);
    expect(screen.indexOf(RARE_CASE)).toBeLessThan(screen.indexOf('Vorschläge (die App'));
    expect(shown(COMMON)).toContain('Vorschläge (die App');
    expect(once(shown(COMMON))).toBe(0);
  });

  it('on the check sheet of the PDF, once above the proposals', async () => {
    const font = (name: string) =>
      new Uint8Array(readFileSync(new URL(`../../assets/fonts/${name}`, import.meta.url)));
    const fonts = {
      sans: font('NotoSans-Regular.subset.ttf'),
      bold: font('NotoSans-SemiBold.subset.ttf'),
      mono: font('NotoSansMono-Regular.subset.ttf'),
    };
    const text = async (questionnaire: Questionnaire) => {
      const { bytes } = await writeQuestionnairePdf(
        { questionnaire, form, origin: 'published', config: {}, created: NOW },
        fonts,
      );
      const { lines } = await readPdfText(pdfjs as unknown as PdfJsLike, bytes);
      return lines.join('\n');
    };
    const marked = await text(RARE);
    expect(once(marked)).toBe(1);
    expect(marked.indexOf(RARE_CASE)).toBeLessThan(marked.indexOf('Vorschlag Personengruppe'));
    expect(once(await text(COMMON))).toBe(0);
  }, 300_000);

  it('in the hand-over with the proposals to check, never in the import file', () => {
    const parsed = parseExportMappings(structuredClone(mappingsRaw));
    const mapping = parsed.ok ? parsed.mappings[0] : undefined;
    if (!mapping) throw new Error('mapping');
    const built = (q: Questionnaire) =>
      buildLugImport(q, form.definition, mapping, {
        mandantennummer: '12',
        mitarbeiternummer: '42',
        mode: 'neu',
        inputs: { lohnart: '200', kasse: '12345678' },
      });
    const { text, checks } = built(RARE);
    expect(checks[0]).toBe(RARE_CASE);
    expect(checks.slice(1)).not.toContain(RARE_CASE);
    expect(text).toBeDefined();
    expect(text).not.toContain('Seltene');
    expect(built(COMMON).checks).not.toContain(RARE_CASE);
  });
});

describe('definition rules', () => {
  const problems = (edit: (d: FormDefinition) => void) => {
    const draft = structuredClone(form.definition) as FormDefinition;
    edit(draft);
    const parsed = parseFormDefinition(draft);
    return parsed.ok ? [] : parsed.issues.map((i) => `${i.path} ${i.message}`);
  };
  const first = (d: FormDefinition) => {
    const entry = d.commonCases?.cases[0];
    if (!entry) throw new Error('no case');
    return entry;
  };

  it.each<[string, (d: FormDefinition) => void, string]>([
    [
      'an unknown field',
      (d) => void (first(d).when = { field: 'gibtEsNicht', equals: true }),
      '$.commonCases.cases[0].when.field unknown field "gibtEsNicht"',
    ],
    [
      'an unknown test',
      (d) => void (first(d).test = { fn: 'gibtEsNicht', args: ['status'] }),
      '$.commonCases.cases[0].test',
    ],
    [
      'a case that always holds',
      (d) => {
        delete first(d).when;
        delete first(d).test;
      },
      '$.commonCases.cases[0] a hint needs a condition or a test',
    ],
    ['the same id twice', (d) => void d.commonCases?.cases.push(first(d)), 'duplicate hint id'],
    [
      'an unknown key',
      (d) => void Object.assign(first(d), { message: 'x' }),
      '$.commonCases.cases[0]',
    ],
    ['no case at all', (d) => void (d.commonCases = { cases: [] }), '$.commonCases.cases'],
    ['no proposals', (d) => void delete d.derivations, 'common cases need derivations'],
  ])('refuses %s', (_name, edit, message) => {
    expect(problems(edit)).toEqual(expect.arrayContaining([expect.stringContaining(message)]));
  });
});

// The whole grid and all published examples: slow on a busy machine.
describe('how many are marked', { timeout: 60_000 }, () => {
  it('in the variant grid: every common one listed', () => {
    const variants = variantsOf(form);
    const common = variants.filter((v) => !rareOf(v.questionnaire));
    expect(variants).toHaveLength(104);
    expect(common.map(variantName)).toMatchInlineSnapshot(`
      [
        "sv-pflichtig, 1.500 € (Übergangsbereich) · Arbeitnehmer/in, gesetzlich",
        "sv-pflichtig, 1.500 € (Übergangsbereich) · Altersvollrente vor der Regelaltersgrenze",
        "sv-pflichtig, 1.500 € (Übergangsbereich) · Altersvollrente nach der Regelaltersgrenze",
        "sv-pflichtig, 1.500 € (Übergangsbereich) · mit einem anderen Minijob (300 €)",
        "sv-pflichtig, 3.000 € · Arbeitnehmer/in, gesetzlich",
        "sv-pflichtig, 3.000 € · Altersvollrente vor der Regelaltersgrenze",
        "sv-pflichtig, 3.000 € · Altersvollrente nach der Regelaltersgrenze",
        "sv-pflichtig, 3.000 € · mit einem anderen Minijob (300 €)",
        "sv-pflichtig, 7.500 € (über der JAEG), Firmenzahler · Arbeitnehmer/in, gesetzlich",
        "sv-pflichtig, 7.500 € (über der JAEG), privat · Arbeitnehmer/in, privat",
        "Minijob, 450 € · Arbeitnehmer/in, gesetzlich · RV-Befreiung nein",
        "Minijob, 450 € · Arbeitnehmer/in, gesetzlich · RV-Befreiung ja",
        "Minijob, 450 € · Arbeitnehmer/in, privat · RV-Befreiung nein",
        "Minijob, 450 € · Arbeitnehmer/in, privat · RV-Befreiung ja",
        "Minijob, 450 € · Arbeitnehmer/in mit Hauptbeschäftigung · RV-Befreiung nein",
        "Minijob, 450 € · Arbeitnehmer/in mit Hauptbeschäftigung · RV-Befreiung ja",
        "Minijob, 450 € · Schüler/in (allgemeinbildende Schule) · RV-Befreiung nein",
        "Minijob, 450 € · Schüler/in (allgemeinbildende Schule) · RV-Befreiung ja",
        "Minijob, 450 € · Student/in · RV-Befreiung nein",
        "Minijob, 450 € · Student/in · RV-Befreiung ja",
        "Minijob, 450 € · Altersvollrente vor der Regelaltersgrenze · RV-Befreiung nein",
        "Minijob, 450 € · Altersvollrente vor der Regelaltersgrenze · RV-Befreiung ja",
        "Minijob, 450 € · Altersvollrente nach der Regelaltersgrenze · RV-Befreiung nein",
        "Minijob, 450 € · Altersvollrente nach der Regelaltersgrenze · RV-Befreiung ja",
        "Minijob, 450 € · arbeitslos mit Arbeitslosengeld · RV-Befreiung nein",
        "Minijob, 450 € · arbeitslos mit Arbeitslosengeld · RV-Befreiung ja",
        "Minijob mit Stundenlohn, erwartet 500 € im Monat · Arbeitnehmer/in, gesetzlich · RV-Befreiung nein",
        "Minijob mit Stundenlohn, erwartet 500 € im Monat · Arbeitnehmer/in, gesetzlich · RV-Befreiung ja",
        "Minijob, 603 € (Grenze) · Arbeitnehmer/in, gesetzlich · RV-Befreiung nein",
        "Minijob, 603 € (Grenze) · Arbeitnehmer/in, gesetzlich · RV-Befreiung ja",
        "Minijob, 603 € (Grenze) · Arbeitnehmer/in, privat · RV-Befreiung nein",
        "Minijob, 603 € (Grenze) · Arbeitnehmer/in, privat · RV-Befreiung ja",
        "kurzfristige Aushilfe, 1.500 € · Schüler/in (allgemeinbildende Schule)",
        "kurzfristige Aushilfe, 1.500 € · Student/in",
        "Ausbildung, 900 € · Arbeitnehmer/in, gesetzlich",
        "Pflichtpraktikum im Studium, 900 € · Student/in",
        "Werkstudent/in, 1.200 € · Student/in",
        "Werkstudent/in nur in den Semesterferien, 1.200 € · Student/in",
      ]
    `);
  });

  it('and none unmarked asks for a check because of a rare circumstance', () => {
    const checked = variantsOf(form).filter(
      (v) => !rareOf(v.questionnaire) && [v.pgr, v.bgr, v.uebergang].some((d) => d?.check),
    );
    // The persons of the grid leave the question about earlier jobs of the year open.
    expect(checked.map(variantName)).toEqual([
      'kurzfristige Aushilfe, 1.500 € · Schüler/in (allgemeinbildende Schule)',
      'kurzfristige Aushilfe, 1.500 € · Student/in',
    ]);
  });

  it('in the official and published examples', () => {
    const known = new Set(
      form.definition.sections.flatMap((s) => s.fields.map((field) => field.id)),
    );
    // A question only an older version asked is left out.
    const asked = (answers: Answers) =>
      Object.fromEntries(Object.entries(answers).filter(([id]) => known.has(id)));
    const count = (name: string) => {
      const faelle = EXAMPLES.filter((c) => c.file === `${name}.json`);
      const marked = faelle.filter((c) => rare(asked(c.person), asked(c.arbeitgeber)));
      return `${name}: ${marked.length} of ${faelle.length}`;
    };
    expect(['faelle', 'kassen', 'kurse', 'aok'].map(count)).toMatchInlineSnapshot(`
      [
        "faelle: 61 of 85",
        "kassen: 49 of 77",
        "kurse: 51 of 78",
        "aok: 11 of 16",
      ]
    `);
  });
});
