// What a file or a form may hold too much of: at the limit it is read, one more is refused with a
// message that names the thing. How the app behaves with files that large is checked by
// tests/netz/manipulierteDateien.test.ts.
import { describe, expect, it } from 'vitest';
import { beispielForm, QUESTIONNAIRE_ID, tableForm } from '../../tests/support/sample';
import { buildPackage, decodePackage } from './dataPackage';
import { fieldsById } from './form';
import { checkFormDefinition, DEFINITION_LIMITS } from './formDefinition';
import { definitionHash, registryOf } from './formRegistry';
import type { PartData } from './form';
import type { CheckHint, FieldDefinition, FormDefinition, Questionnaire } from './model';
import { MAX_ROWS } from './normalize';
import { MAX_SHOWN_TEXT, packageExcess } from './packageLimits';

const form = tableForm();

/** A file whose person part has these versions, the last one a draft. */
const withVersions = (...versions: PartData[]): Questionnaire => ({
  format: 'fragebogen',
  formatVersion: 1,
  questionnaireId: QUESTIONNAIRE_ID,
  form: {
    id: form.definition.id,
    version: form.definition.version,
    definitionHash: form.definitionHash,
  },
  parts: { person: versions.map((data) => ({ role: 'person', status: 'draft', data })) },
  receipts: [],
});
const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ rowId: `r${i + 1}`, kindName: 'Anna' }));

describe('the answers of a file', () => {
  it('may fill every row a table takes; one more is refused with its name', () => {
    expect(
      packageExcess(withVersions({ kinder: rows(MAX_ROWS) }), form.definition),
    ).toBeUndefined();
    const message = 'Die Tabelle „Kinder“ hat 31 Zeilen, möglich sind höchstens 30.';
    const tooMany = { kinder: rows(MAX_ROWS + 1) };
    expect(packageExcess(withVersions(tooMany), form.definition)).toBe(message);
    // Also in a version that is not the current one: it is compared and listed, too.
    expect(packageExcess(withVersions(tooMany, {}), form.definition)).toBe(message);
  });

  it('is refused as a whole by the import, with what there is too much of', () => {
    const file = buildPackage(withVersions({ kinder: rows(MAX_ROWS + 1) }), form);
    expect(decodePackage(file, registryOf([form]))).toMatchObject({
      ok: false,
      tooMuch: 'Die Tabelle „Kinder“ hat 31 Zeilen, möglich sind höchstens 30.',
    });
  });

  it('may hold two million characters of text in all', () => {
    const text = 'x'.repeat(MAX_SHOWN_TEXT);
    const full = withVersions({ bemerkungen: text });
    expect(packageExcess(full, form.definition)).toBeUndefined();
    const more = withVersions({ bemerkungen: text, nachname: 'x' });
    expect(packageExcess(more, form.definition)).toBe(
      'Die Antworten ergeben mehr als 2.000.000 Zeichen Text.',
    );
  });

  // Audit 2026-12-25: with an altered newest version the Kanzlei shows the one before it.
  it('counts every version, not only the newest', () => {
    const long = { bemerkungen: 'x'.repeat(MAX_SHOWN_TEXT + 1) };
    for (const file of [withVersions(long, {}, {}), withVersions({}, long, {})]) {
      expect(packageExcess(file, form.definition)).toContain('mehr als 2.000.000 Zeichen Text');
    }
    // Versions that are each within the limit are not added up, only their number has an end.
    const versions = (count: number) =>
      withVersions(
        ...Array.from({ length: count }, (_, i) => ({
          bemerkungen: `${i}`.padEnd(MAX_SHOWN_TEXT, 'x'),
        })),
      );
    expect(packageExcess(versions(10), form.definition)).toBeUndefined();
    expect(packageExcess(versions(11), form.definition)).toBe(
      'Die Antworten aller Fassungen ergeben mehr als 20.000.000 Zeichen Text.',
    );
  });

  it('counts an answer in every proposal that gives it as its value', () => {
    const definition = structuredClone(form.definition);
    const table = (i: number) => ({
      id: `v${i}`,
      label: 'V',
      rules: [{ valueFrom: 'bemerkungen', reason: 'x' }],
    });
    // One on its own and one inside a joined proposal, which names it as value and as fact.
    definition.derivations = [table(0), table(1), { id: 'zusammen', label: 'Z', parts: ['v1'] }];
    const file = (length: number) => withVersions({ bemerkungen: 'x'.repeat(length) });
    expect(packageExcess(file(MAX_SHOWN_TEXT / 4), definition)).toBeUndefined();
    expect(packageExcess(file(MAX_SHOWN_TEXT / 4 + 1), definition)).toContain('Zeichen Text');
  });

  it('counts an answer in every question that takes it over', () => {
    const definition = structuredClone(form.definition);
    const source = fieldsById(definition).get('bemerkungen') as FieldDefinition;
    const copy = (i: number): FieldDefinition => ({
      ...source,
      id: `kopie${i}`,
      role: 'arbeitgeber',
      fromRole: { role: 'person', field: 'bemerkungen' },
    });
    definition.sections[0]?.fields.push(...Array.from({ length: 9 }, (_, i) => copy(i)));
    const file = (length: number) => withVersions({ bemerkungen: 'x'.repeat(length) });
    expect(packageExcess(file(MAX_SHOWN_TEXT / 10), definition)).toBeUndefined();
    expect(packageExcess(file(MAX_SHOWN_TEXT / 10 + 1), definition)).toContain('Zeichen Text');
  });
});

describe('the form a file brings along', () => {
  const messages = (change: (definition: FormDefinition) => void) => {
    const definition = structuredClone(beispielForm().definition);
    change(definition);
    return checkFormDefinition(definition).map(({ message }) => message);
  };
  const base = fieldsById(beispielForm().definition).get('bemerkungen') as FieldDefinition;
  const fields = (count: number) =>
    Array.from({ length: count }, (_, i): FieldDefinition => ({ ...base, id: `neu${i}` }));
  const already = [...beispielForm().definition.sections].flatMap((s) => s.fields).length;
  const hints = (count: number) =>
    Array.from({ length: count }, (_, i): CheckHint => ({
      id: `h${i}`,
      when: { field: 'nachname', answered: true },
      message: 'x',
    }));
  const table = (columns: number, help: string): FieldDefinition => ({
    ...base,
    id: 'tabelle',
    type: 'repeatGroup',
    columns: fields(columns).map((column) => ({ ...column, help })),
  });

  it.each<[string, (over: number) => (definition: FormDefinition) => void, string]>([
    [
      'fields',
      (over) => (d) =>
        d.sections[0]?.fields.push(...fields(DEFINITION_LIMITS.fields - already + over)),
      '1001 fields, at most 1000',
    ],
    [
      'columns',
      (over) => (d) => d.sections[0]?.fields.push(table(DEFINITION_LIMITS.columns + over, 'x')),
      '41 columns, at most 40',
    ],
    [
      'hints',
      (over) => (d) => {
        delete d.exclusions;
        delete d.derivations;
        d.checkHints = hints(DEFINITION_LIMITS.rules + over);
      },
      '2001 hints, exclusions and rules, at most 2000',
    ],
    [
      'parts of joined proposals',
      (over) => (d) => {
        delete d.exclusions;
        delete d.checkHints;
        // Each joined proposal counts, and every part it names: 2 rules + 666 × 3.
        const tables = ['a', 'b'].map((id) => ({
          id,
          label: 'V',
          rules: [{ value: '1', reason: 'x' }],
        }));
        const joined = Array.from({ length: (DEFINITION_LIMITS.rules - 2) / 3 }, (_, i) => ({
          id: `j${i}`,
          label: 'J',
          parts: ['a', 'b'],
        }));
        d.derivations = [...tables, ...joined];
        if (over > 0) d.checkHints = hints(over);
      },
      '2001 hints, exclusions and rules, at most 2000',
    ],
    [
      'characters in its proposals',
      (over) => (d) => {
        delete d.exclusions;
        d.roles.forEach((role) => Object.assign(role, { label: 'R' }));
        const each = DEFINITION_LIMITS.proposalText / 10 - d.roles.length - 'VJ'.length;
        const reason = 'x'.repeat(each);
        // The table stands only inside the ten joined proposals, which each repeat its reason.
        d.derivations = [
          { id: 'a', label: 'V', rules: [{ value: '1', reason }] },
          ...Array.from({ length: 10 }, (_, i) => ({
            id: `j${i}`,
            label: over > 0 && i === 0 ? 'JJ' : 'J',
            parts: ['a'],
          })),
        ];
      },
      '1000001 characters in all proposals, at most 1000000',
    ],
    [
      'options',
      (over) => (d) => {
        const options = Array.from({ length: DEFINITION_LIMITS.options + over }, (_, i) => ({
          id: `o${i}`,
          label: `${i}`,
        }));
        d.sections[0]?.fields.push({ ...base, id: 'wahl', type: 'choice', options });
      },
      '2001 answers, at most 2000',
    ],
    [
      'match keys',
      (over) => (d) => {
        const [key] = d.matchKeys;
        if (!key) throw new Error('no match key');
        d.matchKeys = Array.from({ length: DEFINITION_LIMITS.matchKeys + over }, () => key);
      },
      '101 match keys, at most 100',
    ],
    [
      'characters in the label of a match key',
      (over) => (d) => {
        (d.matchKeys[0] as { label: string }).label = 'x'.repeat(DEFINITION_LIMITS.label + over);
      },
      '1001 characters in a label, at most 1000',
    ],
    [
      'characters in the label of a role',
      (over) => (d) => {
        (d.roles[0] as { label: string }).label = 'x'.repeat(DEFINITION_LIMITS.label + over);
      },
      '1001 characters in a label, at most 1000',
    ],
    [
      'characters in the label of an answer',
      (over) => (d) => {
        const options = [{ id: 'a', label: 'x'.repeat(DEFINITION_LIMITS.label + over) }];
        d.sections[0]?.fields.push({ ...base, id: 'wahl', type: 'choice', options });
      },
      '1001 characters in a label, at most 1000',
    ],
    [
      'placeholders',
      (over) => (d) => {
        const question = ' {nachname}'.repeat(DEFINITION_LIMITS.placeholders + over);
        d.sections.at(-1)?.fields.push({ ...base, id: 'frage', question });
      },
      '11 placeholders in one text, at most 10',
    ],
  ])('may have as many %s as the limit says, not one more', (_name, make, message) => {
    const said = (over: number) => messages(make(over)).filter((m) => m.includes('at most'));
    expect(said(0)).toEqual([]);
    expect(said(1)).toEqual([message]);
  });

  it('may not repeat long texts of its columns in every row', () => {
    const add = (help: number) => (d: FormDefinition) =>
      d.sections[0]?.fields.push(table(5, 'x'.repeat(help)));
    expect(messages(add(5_000)).filter((m) => m.includes('at most'))).toEqual([]);
    expect(messages(add(7_000)).join()).toContain('characters in all rows, at most 1000000');
  });

  it('is refused with the file that brings it', () => {
    const definition = structuredClone(form.definition);
    definition.sections[0]?.fields.push(...fields(DEFINITION_LIMITS.fields));
    const large = { definition, definitionHash: definitionHash(definition) };
    const questionnaire = withVersions({});
    questionnaire.form = { ...questionnaire.form, definitionHash: large.definitionHash };
    const raw = { format: 'fragebogen-paket', formatVersion: 1, questionnaire, definition };
    expect(decodePackage(raw, registryOf([])).ok).toBe(false);
  });
});
