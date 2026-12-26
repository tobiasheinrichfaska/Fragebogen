// The local mappings of this machine (config/export.local.json, gitignored — they name the payroll
// program's fields). Runs only where the file exists; in the public repo it is skipped, which is NOT a
// pass for the mapping (see CLAUDE.md). Fictitious data.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodeWindows1252 } from '../../src/logic/windows1252';
import {
  checkExportMapping,
  mappingFor,
  parseExportMappings,
  type ExportMapping,
} from '../../src/logic/exportMapping';
import { RARE_CASE } from '../../src/logic/derivations';
import { fieldsById } from '../../src/logic/form';
import { compareVersions, type RegisteredForm } from '../../src/logic/formRegistry';
import {
  buildLugImport,
  neededInputs,
  NOT_WRITTEN,
  type LugEntries,
  type LugImport,
} from '../../src/logic/lugImport';
import type { FieldValue, Questionnaire } from '../../src/logic/model';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import {
  definitionFiles,
  DRAFTS_DIR,
  FIXTURE_FORMS_DIR,
  FORMS_DIR,
  formVersion,
  newestPublished,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';
import { praktikum, student, werkstudent, withBoth } from '../support/svRegeln';

const FILE = join(__dirname, '..', '..', 'config', 'export.local.json');
const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
const form110 = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.1.0.json')));
const sofort = newestPublished('sofortmeldung');
const sofortFrozen = registeredFrom(
  readJson(join(FIXTURE_FORMS_DIR, 'sofortmeldung', '0.1.0.json')),
);

type Answers = Record<string, unknown>;
function filled(
  target: RegisteredForm,
  role: string,
  values: Answers,
  base: Questionnaire,
): Questionnaire {
  let q = ok(startPart(base, target, role));
  for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, target, role, id, raw));
  return q;
}

const PERSON: Answers = {
  familienname: 'Musterfrau',
  vorname: 'Erika',
  geburtsdatum: '17.05.1990',
  geburtsort: 'Musterstadt',
  geborenInDeutschland: true,
  geschlecht: 'weiblich',
  deutscheStaatsangehoerigkeit: true,
  anschriftAusland: false,
  strassenname: 'Musterweg',
  hausnummer: '1',
  postleitzahl: '12345',
  wohnort: 'Musterstadt',
  zahlungsweg: 'ueberweisung',
  iban: 'DE89 3704 0044 0532 0130 00',
  weitereBeschaeftigung: false,
  krankenversicherung: 'gesetzlich',
  krankenkasse: 'Muster-BKK',
  schulabschluss: 'abitur',
  berufsabschluss: 'bachelor',
  steuerId: '86095742719',
  dienstverhaeltnis: 'erstes',
  steuerklasse: '1',
  kinderfreibetraege: '0',
  kirchensteuer: 'ev',
};
const EMPLOYER: Answers = {
  agPersonalnummer: '42',
  agBeschaeftigungsbeginn: '02.11.2026',
  agEntgeltArt: 'monatsentgelt',
  agMonatsentgelt: '2.500,00',
  agBeschaeftigungsart: 'svpflichtig',
  agTaetigkeit: 'Verkauf',
  agKldb: '62102',
  agArbeitnehmerueberlassung: false,
  agBefristet: false,
  agArbeitszeitform: 'vollzeit',
  agUrlaubstage: '30',
};
const INPUTS = { lohnartGehalt: '2000', kkBetriebsnummer: '12345678', kkNummer: '1' };

function questionnaire(person: Answers = PERSON, employer: Answers = EMPLOYER): Questionnaire {
  const base = createQuestionnaire(QUESTIONNAIRE_ID, form);
  return filled(form, 'arbeitgeber', employer, filled(form, 'person', person, base));
}

// Vitest runs the body of a skipped suite too (to collect its tests), so the file is read only where
// it exists — reading it unconditionally made the whole file fail without it (found 2026-11-14).
const HAS_FILE = existsSync(FILE);

describe.skipIf(!HAS_FILE)('local export mappings (config/export.local.json)', () => {
  const parsed = parseExportMappings(HAS_FILE ? JSON.parse(readFileSync(FILE, 'utf8')) : []);
  const mappings = parsed.ok ? parsed.mappings : [];
  const lug = mappings.find((m) => mappingFor(m, form.definition)) as ExportMapping;
  const build = (q: Questionnaire, entries: LugEntries = {}) =>
    buildLugImport(q, form.definition, lug, {
      mandantennummer: '10001',
      mode: 'neu',
      inputs: INPUTS,
      ...entries,
    });

  it('decodes and fits the Personalfragebogen and the Sofortmeldung', () => {
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
    expect(lug).toBeDefined();
    for (const target of [form, sofort]) {
      const own = mappings.filter((m) => mappingFor(m, target.definition));
      expect(own).toHaveLength(1);
      for (const mapping of own) expect(checkExportMapping(mapping, target.definition)).toEqual([]);
    }
    // The frozen Sofortmeldung 0.1.0 (street with number, nationality as text) has none.
    expect(mappings.some((m) => mappingFor(m, sofortFrozen.definition))).toBe(false);
  });

  it('has a mapping for every shipped version of a mapped form (2026-11-03: 0.3.0 had none)', () => {
    const mapped = new Set(mappings.map((m) => m.form));
    const shipped = [...definitionFiles(FORMS_DIR), ...definitionFiles(DRAFTS_DIR)]
      .filter((file) => file.file.endsWith('.json'))
      .map((file) => registeredFrom(readJson(file.path)).definition)
      .filter((definition) => mapped.has(definition.id));
    const without = shipped
      .filter((definition) => !mappings.some((m) => mappingFor(m, definition)))
      .map((definition) => `${definition.id} ${definition.version}`);
    expect(without).toEqual([]);
    for (const definition of shipped) {
      for (const mapping of mappings.filter((m) => mappingFor(m, definition))) {
        expect(checkExportMapping(mapping, definition), definition.version).toEqual([]);
      }
    }
  });

  it('asks for wage type and health insurer, and writes a complete file once they are entered', () => {
    const q = questionnaire();
    expect(neededInputs(q, form.definition, lug).map((n) => n.input.id)).toEqual([
      'lohnartGehalt',
      'kkBetriebsnummer',
      'kkNummer',
    ]);
    const without = build(q, { inputs: {} });
    expect(without.problems).toEqual([
      expect.stringContaining('„Betriebsnummer der Krankenkasse“, „KK-Nr.'),
      expect.stringContaining('„Lohnart für das Monatsentgelt“ oben eintragen – Datensatz'),
    ]);
    const result = build(q);
    expect(result.blocking).toEqual([]);
    expect(result.problems).toEqual([]);
    expect(result.notes).toEqual([]);
    const text = result.text ?? '';
    expect(text.split('\r\n').length).toBeGreaterThan(30);
    expect(text).toContain('\r\n3;42;Musterfrau;Erika;02.11.2026;11/2026\r\n');
    expect(text).toContain(';11/2026;1;1;1;1');
    expect(text).toContain(';11/2026;12345678;1');
    expect(text).toContain(';2000;2500,00;mtl;11/2026');
    expect(text).toContain('62102');
    expect(encodeWindows1252(text).ok).toBe(true);
  });

  it('takes the health insurer of a Minijobber into its own field', () => {
    const q = questionnaire(PERSON, {
      ...EMPLOYER,
      agMonatsentgelt: '500,00',
      agBeschaeftigungsart: 'minijob',
    });
    expect(neededInputs(q, form.definition, lug).map((n) => n.input.id)).toEqual([
      'lohnartGehalt',
      'kkBetriebsnummer',
    ]);
    // Its own field takes only the insurer's number (no KK-Nr.); field names stay in the local file.
    const text = build(q).text ?? '';
    expect(text).toContain(';11/2026;12345678\r\n');
    expect(text).not.toContain(';11/2026;12345678;1');
  });

  it('writes more than three child allowances, another church tax code and Personengruppe 120', () => {
    const q = questionnaire({
      ...PERSON,
      bezugRente: true,
      rentenart: 'altersvoll',
      renteSeit: '01.01.2026',
      kinderfreibetraege: '4,5',
      kirchensteuer: 'andere',
      kirchensteuerAndere: 'Jüdische Gemeinde Musterstadt',
    });
    const needed = neededInputs(q, form.definition, lug);
    expect(needed.find((n) => n.input.id === 'konfession')?.context).toEqual([
      { label: 'Religionsgemeinschaft', value: 'Jüdische Gemeinde Musterstadt' },
    ]);
    const result = build(q, { inputs: { ...INPUTS, konfession: 'ib' } });
    expect(result.blocking).toEqual([]);
    expect(result.problems).toEqual([]);
    const text = result.text ?? '';
    expect(text).toContain(';11/2026;1;;4,5');
    expect(text).toContain(';11/2026;ib');
    expect(text).toContain(';11/2026;120');
    expect(text).toContain(';01.01.2026;11/2026;1');
    expect(result.notes).toEqual([
      expect.stringContaining('Personengruppe 120 fehlt in der Werteliste'),
    ]);
  });

  /** Every published form version that has a mapping; on request the drafts too. */
  const mappedForms = (drafts = false): RegisteredForm[] => {
    const targets = [FORMS_DIR, ...(drafts ? [DRAFTS_DIR] : [])]
      .flatMap((dir) => definitionFiles(dir))
      .filter((file) => file.file.endsWith('.json'))
      .map((file) => registeredFrom(readJson(file.path)))
      .filter((target) => mappings.some((m) => mappingFor(m, target.definition)));
    expect(targets.length).toBeGreaterThan(0);
    return targets;
  };

  /** Runs the example through every published version of the Personalfragebogen; on request the draft too. */
  const everyVersion = (
    person: Answers,
    employer: Answers,
    check: (result: LugImport, version: string) => void,
    inputs: Record<string, string> = {},
    drafts = false,
  ) => {
    const versions = mappedForms(drafts).filter((f) => f.definition.id === 'personalfragebogen');
    expect(versions.length).toBeGreaterThan(0);
    for (const target of versions) {
      const own = mappings.find((m) => mappingFor(m, target.definition)) as ExportMapping;
      const base = createQuestionnaire(QUESTIONNAIRE_ID, target);
      // Tobias 2026-12-26: from 1.6.0 on the form does not ask what the Kanzlei knows of every firm.
      const asked = fieldsById(target.definition);
      const answers = Object.entries({ ...EMPLOYER, ...employer }).filter(
        ([id]) => id !== 'agGefahrtarif' || asked.has(id),
      );
      const q = filled(
        target,
        'arbeitgeber',
        Object.fromEntries(answers),
        filled(target, 'person', { ...PERSON, ...person }, base),
      );
      const result = buildLugImport(q, target.definition, own, {
        mandantennummer: '10001',
        mode: 'neu',
        inputs: { ...INPUTS, ...inputs },
      });
      check(result, target.definition.version);
    }
  };

  // Audit 2026-12-24: a factor typed with a point and a contract number longer than the program's
  // field went into the file as they were.
  it('writes the factor with a comma and names a contract number that is too long', () => {
    everyVersion(
      { steuerklasse: '4f', faktor: '0.912' },
      { agVwl: true, agVwlVertrag: 'Bausparvertrag Nr. 1234567890123' },
      (result, version) => {
        expect(result.text ?? '', version).toContain(';4;0,912;');
        expect(result.text ?? '', version).not.toContain('Bausparvertrag');
        expect(result.problems.join(' '), version).toContain('zu lang für das Lohnprogramm');
      },
    );
  });

  it('names an e-mail address that is too long instead of writing it', () => {
    const domain = '@beispiel.example';
    const fits = `${'a'.repeat(60 - domain.length)}${domain}`;
    everyVersion({ email: fits }, {}, (result, version) => {
      expect(result.text ?? '', version).toContain(fits);
      expect(result.problems, version).toEqual([]);
    });
    everyVersion({ email: `a${fits}` }, {}, (result, version) => {
      expect(result.text ?? '', version).not.toContain(domain);
      expect(result.problems.join(' '), version).toContain('zu lang für das Lohnprogramm');
    });
  });

  // Audit 2026-12-24: a trainee's pay and most working-time models disappeared without a word.
  it('writes or names every kind of pay and every working-time model', () => {
    /** Answers and written value of the options the mapping writes; the others must be named. */
    const written: Record<string, { answers: Answers; value: string }> = {
      stundenlohn: { answers: { agStundenlohn: '14,57' }, value: '14,57' },
      monatsentgelt: { answers: { agMonatsentgelt: '2.501,00' }, value: '2501,00' },
      festeTage: { answers: { agArbeitstageFest: ['mo'], agStdMo: '7,25' }, value: '7,25' },
      wechselnd: { answers: { agWochenstunden: '33,25' }, value: '33,25' },
      gleitzeit: { answers: { agWochenstunden: '33,25' }, value: '33,25' },
      vertrauen: { answers: { agWochenstunden: '33,25' }, value: '33,25' },
    };
    /** The kind of employment that goes with the pay: another one is a contradiction to clear up first. */
    const fitting: Record<string, Answers> = {
      ausbildungsverguetung: { agBeschaeftigungsart: 'ausbildung' },
    };
    const named = new Set<string>();
    for (const target of mappedForms().filter((f) => f.definition.id === 'personalfragebogen')) {
      const mapping = mappings.find((m) => mappingFor(m, target.definition)) as ExportMapping;
      const base = createQuestionnaire(QUESTIONNAIRE_ID, target);
      const q = filled(target, 'arbeitgeber', EMPLOYER, filled(target, 'person', PERSON, base));
      for (const id of ['agEntgeltArt', 'agArbeitszeitmodell']) {
        const options = fieldsById(target.definition).get(id)?.options ?? [];
        expect(options.length).toBeGreaterThan(0);
        for (const { id: option, label } of options) {
          const own = written[option];
          let answered = q;
          for (const [field, value] of Object.entries({
            ...fitting[option],
            [id]: option,
            ...own?.answers,
          })) {
            answered = ok(setValue(answered, target, 'arbeitgeber', field, value));
          }
          const result = buildLugImport(answered, target.definition, mapping, {
            mandantennummer: '10001',
            mode: 'neu',
            inputs: INPUTS,
          });
          const at = `${target.definition.version} ${option}`;
          const values = result.sheet.map((row) => row.value);
          if (own) {
            expect(result.problems, at).toEqual([]);
            expect(values, at).toContain(own.value);
          } else {
            named.add(option);
            // Without pay in an ordinary job, 1.4.0 leaves a proposal open until that is cleared up.
            const open = option === 'keines' ? 'Vorschlag „?“ ist noch offen' : undefined;
            expect(
              result.problems.filter((p) => open === undefined || !p.endsWith(open)),
              at,
            ).toEqual([expect.stringContaining(`„${label}“`)]);
          }
        }
      }
    }
    expect(named).toContain('ausbildungsverguetung');
    expect(named).toContain('monatsstunden');
  }, 60_000);

  // Audit 2026-12-24: the hours went into a record selected by a calendar week the file left out, the
  // yearly holidays into the field of the current year, and the disability without its date. A
  // record the program selects by a month, year or date is written only together with it.
  it('writes working hours from the month they hold, with the weekly total of fixed days', () => {
    const fixed = {
      agArbeitszeitmodell: 'festeTage',
      agArbeitstageFest: ['mo', 'di', 'fr'],
      agStdMo: '8',
      agStdDi: '7,25',
      agStdFr: '4,5',
    };
    everyVersion({}, fixed, (result, version) => {
      expect(result.problems, version).toEqual([]);
      const text = result.text ?? '';
      expect(text, version).toContain(';11/2026;19,75;8,00;7,25;;;4,50;;\r\n');
    });
    const flexible = { agArbeitszeitmodell: 'gleitzeit', agWochenstunden: '38,5' };
    everyVersion({}, flexible, (result, version) => {
      expect(result.problems, version).toEqual([]);
      expect(result.text ?? '', version).toContain(';11/2026;38,50\r\n');
    });
  });

  it('writes the holidays as the yearly entitlement, with the week they are based on as a note', () => {
    for (const [agUrlaubBezug, basis] of [
      ['tage5', '5-Tage-Woche'],
      ['tage6', '6-Tage-Woche'],
      ['individuell', 'tatsächlichen Arbeitstage'],
    ] as const) {
      const employer = { agBeschaeftigungsbeginn: '01.12.2026', agUrlaubBezug };
      everyVersion({}, employer, (result, version) => {
        expect(result.problems, version).toEqual([]);
        expect(result.text ?? '', version).toMatch(/\r\n\d+;2026;30,0\r\n/);
        expect(result.notes, version).toEqual([expect.stringContaining(basis)]);
        expect(result.notes[0], version).toContain('anteilig');
      });
    }
  });

  it('leaves out and names a disability without the date it holds from', () => {
    const disabled = { agSchwerbehinderung: 'schwerbehindert', agGdb: '50' };
    everyVersion({}, { ...disabled, agSbGueltigAb: '01.02.2020' }, (result, version) => {
      expect(result.problems, version).toEqual([]);
      expect(result.text ?? '', version).toMatch(/;01\.02\.2020;50;J;N\r\n/);
    });
    everyVersion({}, disabled, (result, version) => {
      expect(result.text ?? '', version).not.toContain('50;J;N');
      expect(result.problems, version).toEqual([
        expect.stringMatching(/gültig ab“ selbst erfassen – Datensatz nicht übertragen/),
      ]);
      expect(
        result.sheet.map((row) => row.value),
        version,
      ).toContain('50');
    });
  });

  it('writes tax class V, for which the form asks no child allowances', () => {
    everyVersion({ kinderfreibetraege: null, steuerklasse: '5' }, {}, (result, version) => {
      expect(result.problems, version).toEqual([]);
      expect(result.text ?? '', version).toContain(';11/2026;5;;0;');
    });
    // An answer still open in another class stays named, never written as 0.
    everyVersion({ kinderfreibetraege: null }, {}, (result, version) => {
      expect(result.problems, version).toEqual([expect.stringContaining('unvollständig')]);
    });
  });

  it('writes the name prefixes the payroll program spells differently in its spelling', () => {
    const spelling = {
      'dos santos': 'dos Santos',
      gil: 'Gil',
      "de l '": "de l'",
      'von der': 'von der',
    };
    for (const target of mappedForms()) {
      const mapping = mappings.find((m) => mappingFor(m, target.definition)) as ExportMapping;
      const base = createQuestionnaire(QUESTIONNAIRE_ID, target);
      for (const anschriftAusland of [false, true]) {
        for (const [chosen, expected] of Object.entries(spelling)) {
          const person = { namensbestandteile: true, vorsatzwort: chosen, anschriftAusland };
          const q = filled(target, 'person', person, base);
          const values = buildLugImport(q, target.definition, mapping, {}).sheet.map(
            (row) => row.value,
          );
          const at = `${target.definition.id} ${target.definition.version} ${chosen}`;
          expect(values, at).toContain(expected);
          if (chosen !== expected) expect(values, at).not.toContain(chosen);
        }
      }
    }
  });

  it('says that a person without children under 25 has children all the same', () => {
    everyVersion({ kinder: true, kinderUnter25: '0' }, {}, (result, version) => {
      expect(result.notes, version).toEqual([expect.stringContaining('Elterneigenschaft')]);
    });
    everyVersion({ kinder: true, kinderUnter25: '1' }, {}, (result, version) => {
      expect(result.notes, version).toEqual([]);
    });
  });

  it('writes the file for a place of birth it cannot show, and names it', () => {
    everyVersion({ geburtsort: 'Łódź' }, {}, (result, version) => {
      expect(encodeWindows1252(result.text ?? '').ok, version).toBe(true);
      expect(result.problems, version).toEqual([expect.stringContaining('(Ł, ź)')]);
    });
  });

  // Audit 2026-12-24: insurer, KV status and the 2 % tax followed the kind of employment the employer
  // chose, while Personengruppe and Beitragsgruppen follow the proposal. Field names stay local, so
  // the records are told apart by their labels being named as left out.
  it('leaves out and names insurer and flat tax that do not fit the proposed Personengruppe', () => {
    const named = (result: LugImport, text: string) =>
      result.problems.filter((problem) => problem.includes(text)).length;
    const minijob = { agBeschaeftigungsart: 'minijob', agBesteuerung: 'pauschal2' };
    everyVersion({}, { ...minijob, agMonatsentgelt: '650,00' }, (result, version) => {
      expect(named(result, 'passt nicht zum Vorschlag „Personengruppe“ (101)'), version).toBe(2);
      expect(named(result, 'nach dem Vorschlag „Personengruppe“ (101) nötig'), version).toBe(1);
      expect(result.text ?? '', version).not.toContain(';11/2026;12345678');
      const rare = formVersion('personalfragebogen', version).definition.commonCases
        ? [RARE_CASE]
        : [];
      expect(result.checks, version).toEqual([
        ...rare,
        expect.stringMatching(/^Personengruppe: 101 /),
      ]);
    });
    // A privately insured person: the main insurer (pension insurance) is missing all the same.
    everyVersion(
      { krankenversicherung: 'privat', krankenkasse: null },
      { ...minijob, agMonatsentgelt: '650,00' },
      (result, version) => {
        expect(named(result, '(101) nötig'), version).toBe(1);
      },
    );
    everyVersion({}, { agMonatsentgelt: '500,00' }, (result, version) => {
      expect(named(result, 'passt nicht zum Vorschlag „Personengruppe“ (109)'), version).toBe(1);
      expect(named(result, '(109) nötig'), version).toBe(2);
      expect(result.text ?? '', version).not.toContain(';11/2026;12345678');
    });
    everyVersion(
      {},
      {
        agBeschaeftigungsart: 'kurzfristig',
        agKurzfristigBis: '30.06.2027',
        agKurzfristigArbeitstage: '100',
        agRahmenvereinbarung: false,
        agMonatsentgelt: '1.500,00',
      },
      (result, version) => {
        expect(named(result, 'passt nicht zum Vorschlag „Personengruppe“ (101)'), version).toBe(2);
        expect(named(result, '(101) nötig'), version).toBe(1);
      },
    );
    everyVersion({}, { ...minijob, agMonatsentgelt: '500,00' }, (result, version) => {
      expect(result.problems, version).toEqual([]);
      expect(result.text ?? '', version).toContain(';11/2026;12345678\r\n');
    });
  }, 60_000);

  it('keeps the 5 % tax of farm helpers apart from the 25 %, and names the rate to enter by hand', () => {
    const shifted = (agBesteuerung: string) => {
      const found: string[] = [];
      everyVersion(
        {},
        {
          agBeschaeftigungsart: 'kurzfristig',
          agBefristet: true,
          agBefristungsart: 'kalender',
          agBefristetBis: '18.12.2026',
          agKurzfristigBis: '18.12.2026',
          agKurzfristigArbeitstage: '30',
          agRahmenvereinbarung: false,
          agMonatsentgelt: '1.500,00',
          agBesteuerung,
          agPauschalsteuerAbgewaelzt: true,
        },
        (result, version) => {
          const rate = agBesteuerung === 'pauschal5' ? 'pauschal 5 %' : 'pauschal 25 %';
          expect(result.problems, version).toEqual([expect.stringContaining(rate)]);
          const rows = result.sheet.filter((row) => row.value === 'Ja');
          expect(rows, version).toHaveLength(1);
          found.push(rows[0]?.field ?? '');
        },
      );
      expect(new Set(found).size).toBe(1);
      return found[0];
    };
    expect(shifted('pauschal5')).not.toBe(shifted('pauschal25'));
  });

  // Audit 2026-12-24: the shifting of a 20 % tax went into the field of the 2 % tax.
  it('writes the shifting of a flat tax only for the 2 % of a Minijob, and names it for a rate without a field', () => {
    const yesOrNo = (result: LugImport) =>
      result.sheet.map((row) => row.value).filter((value) => value === 'Ja' || value === 'Nein');
    for (const [agPauschalsteuerAbgewaelzt, shown] of [
      [true, 'Ja'],
      [false, 'Nein'],
    ] as const) {
      const taxed = (agBeschaeftigungsart: string, rate: string) => ({
        agBeschaeftigungsart,
        agMonatsentgelt: '500,00',
        agBesteuerung: `pauschal${rate}`,
        agPauschalsteuerAbgewaelzt,
      });
      everyVersion({}, taxed('minijob', '2'), (result, version) => {
        expect(result.problems, version).toEqual([]);
        expect(yesOrNo(result), version).toEqual([shown]);
      });
      for (const [kind, rate] of [
        ['minijob', '20'],
        ['minijob', '25'],
        ['minijob', '5'],
        ['kurzfristig', '2'],
        ['kurzfristig', '20'],
      ] as const) {
        everyVersion({}, taxed(kind, rate), (result, version) => {
          expect(yesOrNo(result), version).toEqual([]);
          const named = (text: string) => result.problems.filter((p) => p.includes(text)).length;
          expect(named(`„pauschal ${rate} %`), version).toBe(1);
          expect(named(`Abwälzung der Pauschalsteuer: für „${shown}“`), version).toBe(1);
        });
      }
    }
  }, 60_000);

  // Audit 2026-12-24: with the kind of employment left to the Kanzlei („pruefen“) the flat tax and
  // its shifting vanished without a word.
  it('names the flat tax and its shifting when the kind of employment is still to be checked', () => {
    const named = (result: LugImport, text: string) =>
      result.problems.filter((problem) => problem.includes(text)).length;
    const open = { agBeschaeftigungsart: 'pruefen', agMonatsentgelt: '500,00' };
    for (const rate of ['2', '20', '25', '5']) {
      for (const [agPauschalsteuerAbgewaelzt, shown] of [
        [true, 'Ja'],
        [false, 'Nein'],
      ] as const) {
        everyVersion(
          {},
          { ...open, agBesteuerung: `pauschal${rate}`, agPauschalsteuerAbgewaelzt },
          (result, version) => {
            expect(named(result, `„pauschal ${rate} %`), version).toBe(1);
            expect(named(result, `Abwälzung der Pauschalsteuer: für „${shown}“`), version).toBe(1);
          },
        );
      }
    }
    everyVersion({}, { ...open, agBesteuerung: 'pruefen' }, (result, version) => {
      expect(named(result, 'Art der Lohnsteuer: für „Bitte die lohnabrechnende'), version).toBe(1);
      expect(named(result, 'Abwälzung'), version).toBe(0);
    });
    everyVersion({}, { ...open, agBesteuerung: 'elstam' }, (result, version) => {
      expect(named(result, 'Lohnsteuer'), version).toBe(0);
    });
  }, 60_000);

  // Audit 2026-12-25: 1.4.0 asks for the wage tax of a Werkstudent job and of an internship
  // nobody prescribes too; the mapping read it only for a Minijob, an Aushilfe or an open kind.
  it('names the flat tax and its shifting in a Werkstudent job and a voluntary internship', () => {
    const target = formVersion('personalfragebogen', '1.6.0');
    const mapping = mappings.find((m) => mappingFor(m, target.definition)) as ExportMapping;
    const employer = {
      agPersonalnummer: '42',
      agBeschaeftigungsbeginn: '2026-11-02',
      agMonatsentgelt: '600.00',
      agTaetigkeit: 'Verkauf',
      agKldb: '62102',
      agUrlaubstage: '30',
    };
    const short = { agBefristet: true, agBefristetBis: '2027-01-15' };
    const kinds = {
      werkstudent: { job: werkstudent(employer), group: '109' },
      werkstudentKurz: { job: werkstudent({ ...employer, ...short }), group: '110' },
      praktikum: { job: praktikum({ ...employer, agPraktikumBis: '2027-06-30' }), group: '109' },
    };
    const taxProblems = (job: Record<string, FieldValue>, group: string) => {
      const person = { familienname: 'Musterfrau', vorname: 'Erika', vorbeschJahr: false };
      const q = withBoth(student(person), job, target);
      const result = buildLugImport(q, target.definition, mapping, {
        mandantennummer: '10001',
        mode: 'neu',
        inputs: INPUTS,
      });
      expect(result.text).toBeDefined();
      expect(result.sheet.map((row) => row.value)).toContain(group);
      return result.problems.filter((problem) => /pauschal|lohnsteuer/i.test(problem));
    };
    for (const [kind, { job, group }] of Object.entries(kinds)) {
      for (const rate of ['2', '20', '25', '5']) {
        for (const [agPauschalsteuerAbgewaelzt, shown] of [
          [true, 'Ja'],
          [false, 'Nein'],
        ] as const) {
          const flat = { ...job, agBesteuerung: `pauschal${rate}`, agPauschalsteuerAbgewaelzt };
          expect(taxProblems(flat, group), `${kind} ${rate} ${shown}`).toEqual([
            expect.stringContaining(`Art der Lohnsteuer: für „pauschal ${rate} %`),
            expect.stringContaining(`Abwälzung der Pauschalsteuer: für „${shown}“`),
          ]);
        }
      }
      expect(taxProblems({ ...job, agBesteuerung: 'pruefen' }, group), kind).toEqual([
        expect.stringContaining('Art der Lohnsteuer: für „Bitte die lohnabrechnende'),
      ]);
      // Taxed by the Lohnsteuermerkmale: only a Minijob needs the 2 % marker, entered by hand.
      expect(taxProblems({ ...job, agBesteuerung: 'elstam' }, group), kind).toEqual(
        group === '109' ? [expect.stringContaining('(109) nötig, nach den Angaben nicht')] : [],
      );
    }
  });

  // Audit 2026-12-24: only the employer's share was handed over; the deduction from the net pay
  // vanished without a word.
  it('names the savings rate of the capital-forming benefits, with its amount on the sheet', () => {
    const vwl = {
      agVwl: true,
      agVwlArbeitgeber: '10,00',
      agVwlSparrate: '41,23',
      agVwlInstitut: 'Musterbank',
      agVwlVertrag: 'V-77',
      agVwlSeit: '01.2020',
      agVwlIban: 'DE89 3704 0044 0532 0130 00',
    };
    everyVersion(
      {},
      vwl,
      (result, version) => {
        expect(result.problems, version).toEqual([expect.stringContaining('Sparrate')]);
        expect(
          result.sheet.map((row) => row.value),
          version,
        ).toContain('41,23');
        expect(result.text ?? '', version).toContain(';2100;10,00');
        expect(result.text ?? '', version).not.toContain('41,23');
      },
      { lohnartVwl: '2100' },
    );
  });

  // Audit 2026-12-25: the file wrote RV 0, but nobody was told that the Versorgungswerk still has to
  // be assigned in the program. Without an exemption the contributions go to the RV: nothing to assign.
  it('names the Versorgungswerk of an exempt person, with its name and the member number', () => {
    const name = { versorgungswerkName: 'Muster-Versorgungswerk' };
    const member = { ...name, versorgungswerkNummer: 'VW-4711' };
    const named = [expect.stringMatching(/Versorgungswerk.*selbst erfassen/)];
    const run = (person: Answers, check: (result: LugImport, version: string) => void) =>
      everyVersion(person, {}, check, {}, true);
    run({ versorgungswerk: 'befreit', ...member }, (result, version) => {
      expect(result.problems, version).toEqual(named);
      const values = result.sheet.map((row) => row.value);
      expect(values, version).toContain('Muster-Versorgungswerk');
      expect(values, version).toContain('VW-4711');
      expect(result.text, version).toBeDefined();
      expect(result.text, version).not.toContain('VW-4711');
    });
    // The member number is voluntary: the assignment is named without it too.
    run({ versorgungswerk: 'befreit', ...name }, (result, version) => {
      expect(result.problems, version).toEqual(named);
    });
    run({ versorgungswerk: 'offen', ...member }, (result, version) => {
      expect(result.problems, version).toEqual([]);
    });
  });

  it('names department and cost centre, which the program knows by its own numbers', () => {
    const run = (employer: Answers, check: (result: LugImport, version: string) => void) =>
      everyVersion({}, employer, check, {}, true);
    run({ agAbteilung: 'Ost', agKostenstelle: 'KST-77' }, (result, version) => {
      expect(result.problems, version).toEqual([
        expect.stringMatching(/Abteilung.*selbst erfassen/),
        expect.stringMatching(/kostenstelle.*selbst erfassen/i),
      ]);
      const values = result.sheet.map((row) => row.value);
      expect(values, version).toContain('Ost');
      expect(values, version).toContain('KST-77');
      expect(result.text, version).toBeDefined();
      expect(result.text, version).not.toContain('KST-77');
    });
    run({}, (result, version) => {
      expect(result.problems, version).toEqual([]);
    });
  });

  // Audit 2026-12-25: these answers vanished without a word, like department and cost centre before.
  it('names Beschäftigungsbetrieb and Gefahrtarifstelle, known by numbers of the program', () => {
    const units = { agBetriebsstaette: 'Werk Zwei', agGefahrtarif: 'GTS-4711' };
    everyVersion(
      {},
      units,
      (result, version) => {
        const asked = compareVersions(version, '1.6.0') < 0;
        expect(result.problems, version).toEqual([
          expect.stringMatching(/Beschäftigungsbetriebs“ selbst erfassen/),
          ...(asked ? [expect.stringMatching(/Gefahrtarifstelle“ selbst erfassen/)] : []),
        ]);
        const values = result.sheet.map((row) => row.value);
        for (const value of asked ? Object.values(units) : [units.agBetriebsstaette]) {
          expect(values, version).toContain(value);
          expect(result.text, version).toBeDefined();
          expect(result.text, version).not.toContain(value);
        }
      },
      {},
      true,
    );
  });

  it('names the Aktivrente with the answer of the person, but not in a Minijob or an Aushilfe', () => {
    const named = (person: Answers, employer: Answers) => {
      const found: { version: string; problems: string[]; values: string[] }[] = [];
      everyVersion(
        { geburtsdatum: '10.03.1955', ...person },
        employer,
        (result, version) => {
          expect(result.text, version).toBeDefined();
          const own = (text: string) => text.includes('Aktivrente');
          found.push({
            version,
            problems: result.problems.filter(own),
            values: result.sheet.filter((row) => own(row.field)).map((row) => row.value),
          });
        },
        {},
        true,
      );
      return found;
    };
    for (const [aktivrenteMonat, shown] of [
      ['nein', 'Nein'],
      ['ja', 'Ja'],
      ['unbekannt', 'Weiß ich nicht.'],
    ] as const) {
      for (const { version, problems, values } of named({ aktivrenteMonat }, {})) {
        expect(problems, version).toEqual([
          expect.stringMatching(/„Berücksichtigung der Aktivrente“ selbst erfassen/),
        ]);
        expect(values, version).toEqual(['', shown]);
      }
    }
    const minijob = { agBeschaeftigungsart: 'minijob', agMonatsentgelt: '500,00' };
    for (const { version, problems, values } of named({ aktivrenteMonat: 'nein' }, minijob)) {
      expect(problems, version).toEqual([]);
      expect(values, version).toEqual([]);
    }
    // Called a Minijob, but above its limit: the proposal decides, so the answer is not lost.
    const above = { ...minijob, agMonatsentgelt: '650,00' };
    for (const { version, problems } of named({ aktivrenteMonat: 'nein' }, above)) {
      expect(problems, version).toEqual([
        expect.stringMatching(/nach dem Vorschlag „Personengruppe“ \(\d+\) nötig/),
      ]);
    }
    // Before the Regelaltersgrenze nobody is asked.
    for (const { version, problems } of named({ geburtsdatum: '17.05.1990' }, {})) {
      expect(problems, version).toEqual([]);
    }
  }, 60_000);

  // Audit 2026-12-25: the sheet showed the valid-from month of a field the file left out.
  it('shows no value on the sheet that is neither in the file nor named as left out', () => {
    everyVersion(
      {},
      {},
      (result, version) => {
        expect(result.problems, version).toEqual([]);
        const [, data = ''] = (result.text ?? '').split('\r\n[Mitarbeiter]\r\n4;');
        const written = data.split('\r\n').flatMap((line) => line.split(';').slice(1));
        const shown = result.sheet.map((row) => row.value).filter((value) => value !== '');
        expect(shown.length, version).toBe(written.filter((value) => value !== '').length);
      },
      {},
      true,
    );
  });

  it('keeps the entry dates in a change of an employment (1.1.0, agAnlass = aenderung)', () => {
    const lug110 = mappings.find((m) => mappingFor(m, form110.definition)) as ExportMapping;
    expect(lug110).toBeDefined();
    const base = createQuestionnaire(QUESTIONNAIRE_ID, form110);
    const make = (employer: Answers) =>
      filled(form110, 'arbeitgeber', employer, filled(form110, 'person', PERSON, base));
    const run = (employer: Answers, mode: 'neu' | 'vorhanden') =>
      buildLugImport(make(employer), form110.definition, lug110, {
        mandantennummer: '10001',
        mode,
        inputs: INPUTS,
      });
    const change = run(
      {
        ...EMPLOYER,
        agAnlass: 'aenderung',
        agErsteintritt: '01.03.2019',
        agBeschaeftigungsbeginn: '01.01.2027',
      },
      'vorhanden',
    );
    expect(change.blocking).toEqual([]);
    const dates = change.sheet.filter((row) => /^\d\d\.\d\d\.\d{4}$/.test(row.value));
    expect(dates.length).toBeGreaterThan(0);
    // Every date written is the original start: the change date never overwrites an entry date.
    expect(dates.map((row) => row.value)).not.toContain('01.01.2027');
    expect(change.sheet.some((row) => row.value === '01.03.2019')).toBe(true);
    expect(change.sheet.some((row) => /abzurechn/i.test(row.field))).toBe(false);
    // The employee to compare shows the original start, not the change date.
    expect(change.employee.start).toBe('01.03.2019');
    expect(change.text ?? '').toContain('01.03.2019');
    expect(change.text ?? '').not.toContain('01.01.2027');
    // The valid-from months of the changed values are the change month.
    expect(change.text ?? '').toContain(';01/2027;');

    // A new hire (or an answer without agAnlass) keeps writing its start date.
    const hire = run({ ...EMPLOYER, agFrueherBeschaeftigt: false }, 'neu');
    expect(hire.employee.start).toBe('02.11.2026');
    expect(hire.sheet.some((row) => row.value === '02.11.2026')).toBe(true);
    expect(hire.sheet.some((row) => /abzurechn/i.test(row.field))).toBe(true);
  });

  // Audit 2026-12-26: the old pay ran on beside the new one, the flat tax and the insurer of a former
  // Minijob stayed in the program, and nothing said so.
  describe('a change of the employment names what the file before wrote and this one does not', () => {
    const newest = formVersion('personalfragebogen', '1.6.0');
    const mapping = mappings.find((m) => mappingFor(m, newest.definition)) as ExportMapping;
    const mini: Answers = {
      agBeschaeftigungsart: 'minijob',
      agMonatsentgelt: '500,00',
      agBesteuerung: 'pauschal2',
      agPauschalsteuerAbgewaelzt: true,
    };
    const hourly = { agEntgeltArt: 'stundenlohn', agStundenlohn: '15,00', agMonatsentgelt: null };
    const terms: Answers = {
      agBefristet: true,
      agBefristungsart: 'kalender',
      agBefristetBis: '30.06.2027',
      agVwl: true,
      agVwlInstitut: 'Musterbank',
      agVwlVertrag: '4711',
    };
    const run = (answers: Answers, mode: 'neu' | 'vorhanden') => {
      const base = createQuestionnaire(QUESTIONNAIRE_ID, newest);
      const employer = { ...EMPLOYER, ...answers };
      const q = filled(newest, 'arbeitgeber', employer, filled(newest, 'person', PERSON, base));
      return buildLugImport(q, newest.definition, mapping, {
        mandantennummer: '10001',
        mode,
        inputs: { ...INPUTS, lohnartVwl: '1' },
      });
    };
    const change: Answers = {
      agAnlass: 'aenderung',
      agErsteintritt: '02.11.2026',
      agBeschaeftigungsbeginn: '01.03.2027',
    };
    const placeOf = ({ mask, field }: LugImport['sheet'][number]) =>
      `${mask}\n${field.split(' › ')[0]}`;
    it.each<[string, Answers, Answers, number]>([
      ['a raise', {}, { agMonatsentgelt: '3.000,00' }, 0],
      ['Minijob to insured job', mini, {}, 3],
      ['insured job to Minijob', {}, mini, 1],
      ['hourly wage to monthly pay', hourly, {}, 3],
      ['terms that lapse', terms, {}, 3],
    ])('%s', (_name, before, now, atLeast) => {
      const old = run(before, 'neu');
      const { sheet, stays, blocking } = run({ ...now, ...change }, 'vorhanden');
      expect([old.blocking, blocking]).toEqual([[], []]);
      expect(stays[0]).toContain('sonst kann das alte Entgelt neben dem neuen weiterlaufen');
      const here = new Set(sheet.map(placeOf));
      const gone = new Set(
        old.sheet
          .filter((row) => row.value !== '' && row.note?.endsWith(NOT_WRITTEN) !== true)
          .map(placeOf)
          .filter((place) => !here.has(place)),
      );
      expect(gone.size).toBeGreaterThanOrEqual(atLeast);
      const unnamed = [...gone].filter((place) => {
        const [mask = '', field = ''] = place.split('\n');
        return !stays.some(
          (line) =>
            (line.startsWith(`${mask} – `) && line.includes(field)) ||
            (line.startsWith('Leere Felder') && line.includes(mask.split('|').at(-1) ?? mask)),
        );
      });
      // Only a count: no name of the program's fields.
      expect(unnamed.length).toBe(0);
    });
  });

  it('creates the employee from the Sofortmeldung, then completes it from the Personalfragebogen', () => {
    const mapping = mappings.find((m) => mappingFor(m, sofort.definition)) as ExportMapping;
    const early = filled(
      sofort,
      'arbeitgeber',
      { agPersonalnummer: '42', agBeschaeftigungsbeginn: '02.11.2026' },
      filled(
        sofort,
        'person',
        {
          familienname: 'Musterfrau',
          vorname: 'Erika',
          geburtsdatum: '17.05.1990',
          geburtsort: 'Musterstadt',
          geborenInDeutschland: true,
          geschlecht: 'weiblich',
          deutscheStaatsangehoerigkeit: true,
          anschriftAusland: false,
          strassenname: 'Musterweg',
          hausnummer: '1',
          postleitzahl: '12345',
          wohnort: 'Musterstadt',
        },
        createQuestionnaire(QUESTIONNAIRE_ID, sofort),
      ),
    );
    const first = buildLugImport(early, sofort.definition, mapping, {
      mandantennummer: '10001',
      mode: 'neu',
    });
    expect(first.blocking).toEqual([]);
    expect(first.problems).toEqual([]);
    expect(first.text).toContain('\r\n3;42;Musterfrau;Erika;02.11.2026;11/2026\r\n');
    expect(first.text).toContain('Musterweg;1;12345;Musterstadt');
    const later = build(questionnaire(), { mode: 'vorhanden' });
    expect(later.blocking).toEqual([]);
    expect(later.text).not.toContain('\r\n3;42');
    expect(later.text).toContain('\r\n[Mitarbeiter]\r\n4;42\r\n');
  });
});
