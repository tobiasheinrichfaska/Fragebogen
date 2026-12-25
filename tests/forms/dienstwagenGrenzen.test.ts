// Dienstwagen 1.1.0 and 1.2.0, audit follow-up: the texts and rules of the definition. The cases – order
// of the dates, limits, special cases, the proposed rate – stand in tests/faelle/dienstwagen/.
import { join } from 'node:path';
import { formCatalogue } from '../../src/logic/catalogue';
import { checkFormDefinition } from '../../src/logic/formDefinition';
import { issueMessage } from '../../src/logic/issues';
import type { FieldDefinition, FormDefinition } from '../../src/logic/model';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';

const form = registeredFrom(readJson(join(FORMS_DIR, 'dienstwagen', '1.1.0.json')));
const v120 = registeredFrom(readJson(join(FORMS_DIR, 'dienstwagen', '1.2.0.json')));
const fields = new Map(
  form.definition.sections.flatMap((section) => section.fields).map((f) => [f.id, f]),
);
const field = (id: string): FieldDefinition => {
  const found = fields.get(id);
  if (!found) throw new Error(id);
  return found;
};

describe('Dienstwagen — limits', () => {
  it('bounds the numbers', () => {
    expect(field('agCo2')).toMatchObject({ min: 0, max: 500 });
    expect(field('agReichweite')).toMatchObject({ min: 0, max: 1500 });
    expect(field('entfernungKm')).toMatchObject({ min: 0, max: 999 });
    expect(field('entfernungKm').warnAbove).toBeGreaterThan(0);
  });

  // A new special case needs its case there, with the hint that names it to the Kanzlei.
  it('has no special case beyond those of tests/faelle/dienstwagen/sonderfaelle-und-grenzen.json', () => {
    for (const { definition } of [form, v120]) {
      const options = definition.sections
        .flatMap((section) => section.fields)
        .find((f) => f.id === 'agSonderfaelle')?.options;
      expect(options?.map(({ id }) => id)).toEqual([
        'fahrtenbuch',
        'einzelbewertung',
        'wenigerTage',
        'zuzahlung',
        'heimfahrten',
        'fahrer',
        'mehrereNutzer',
        'ladestrom',
        'gehaltsumwandlung',
        'keine',
      ]);
    }
  });

  // Audit 2026-12-22 (finding 11): the message named „keiner davon“ whatever the option is called.
  it('names the option that stands alone in the refusal', () => {
    const renamed = structuredClone(field('agSonderfaelle'));
    const keine = renamed.options?.find((option) => option.id === 'keine');
    if (keine) keine.label = 'Nichts davon';
    expect(issueMessage('choice.exclusive', renamed)).toBe(
      'Bitte „Nichts davon“ nur allein wählen.',
    );
    expect(formCatalogue(form, 'draft')).toContain('keiner davon (nur allein wählbar)');
  });

  it('allows an exclusive option only once and only in a multiple choice', () => {
    const changed = (change: (definition: FormDefinition) => void) => {
      const copy = structuredClone(form.definition) as FormDefinition;
      change(copy);
      return checkFormDefinition(copy).map((issue) => issue.message);
    };
    const find = (definition: FormDefinition, id: string) =>
      definition.sections.flatMap((s) => s.fields).find((f) => f.id === id);
    expect(changed(() => undefined)).toEqual([]);
    expect(
      changed((d) => {
        const option = find(d, 'agSonderfaelle')?.options?.find((o) => o.id === 'fahrtenbuch');
        if (option) option.exclusive = true;
      }),
    ).toContain('at most one exclusive option');
    expect(
      changed((d) => {
        const option = find(d, 'agAntrieb')?.options?.[0];
        if (option) option.exclusive = true;
      }),
    ).toContain('only a multiple choice has an exclusive option');
  });
});

it('1.2.0 differs from 1.1.0 only by the two rules for the ban and their source', () => {
  const { derivations: before = [], ...old } = form.definition;
  const { derivations: after = [], ...next } = v120.definition;
  expect({ ...next, version: old.version, revised: old.revised }).toEqual(old);
  expect(after[0]?.rules?.slice(2)).toEqual(before[0]?.rules);
  expect({ ...after[0], rules: [], source: '' }).toEqual({ ...before[0], rules: [], source: '' });
});

describe('Dienstwagen — facts date', () => {
  it('takes the validity from the day the facts apply', () => {
    expect(form.definition.validity?.field).toBe('agAngabenAb');
  });
});

describe('Dienstwagen — person without an erste Tätigkeitsstätte', () => {
  it('tells the person what to answer when none was named', () => {
    for (const id of ['ersteTaetigkeitsstaette']) {
      expect(field(id).help, id).toMatch(/Haben Sie keine/);
    }
  });
});

describe('Dienstwagen — the two questions about the purchase and the first hand-over', () => {
  it('cites § 52 Abs. 12 the same way in purpose and because', () => {
    const f = field('agAnschaffung');
    expect(f.purpose).toContain('§ 52 Abs. 12 Satz 4 bis 6 EStG');
    expect(f.because).toContain('§ 52 Abs. 12 Satz 4 bis 6 EStG');
    expect(f.because).not.toContain('Satz 5, 6');
  });

  it('explains how the two questions relate', () => {
    expect(field('agAnschaffung').because).toContain('erste Überlassung');
    expect(field('agErstUeberlassung').because).toContain('Kauf oder Leasingbeginn');
  });
});
