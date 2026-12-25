// Joined proposals (Beitragsgruppen, Tätigkeitsschlüssel; Tobias 2026-10-30): their definition rules
// and how they are evaluated. The proposed keys for given answers stand as cases in
// tests/faelle/personalfragebogen/ (held against DEÜV Anlage 16 by tests/faelle/faelle.test.ts).
import { join } from 'node:path';
import { derive } from '../../src/logic/derivations';
import { checkFormDefinition } from '../../src/logic/formDefinition';
import { createQuestionnaire } from '../../src/logic/questionnaire';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { QUESTIONNAIRE_ID } from '../support/sample';

const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
const { definition } = form;

it('shows the parts only inside the joined proposals', () => {
  const q = createQuestionnaire(QUESTIONNAIRE_ID, form);
  expect(derive(q, definition).map((d) => d.id)).toEqual([
    'personengruppe',
    'beitragsgruppen',
    'uebergangsbereich',
    'taetigkeitsschluessel',
  ]);
});

// Audit 2026-12-24: every joined proposal evaluated its rule tables anew, so a crafted definition
// with thousands of them blocked the Kanzlei station and the PDF.
it('evaluates a rule table once, however many joined proposals name it', () => {
  const readsWith = (copies: number) => {
    let reads = 0;
    const derivations = (definition.derivations ?? []).flatMap((derivation) => {
      const { rules, parts } = derivation;
      if (parts) {
        return Array.from({ length: copies }, (_, i) => ({
          ...derivation,
          id: `${derivation.id}${i}`,
        }));
      }
      return [
        Object.defineProperty({ ...derivation }, 'rules', {
          get: () => {
            reads += 1;
            return rules;
          },
        }),
      ];
    });
    const q = createQuestionnaire(QUESTIONNAIRE_ID, form);
    const results = derive(q, { ...definition, derivations });
    expect(results.filter((r) => r.id.startsWith('beitragsgruppen'))).toHaveLength(copies);
    return reads;
  };
  expect(readsWith(20)).toBe(readsWith(1));
});

describe('definition rules for joined proposals', () => {
  const withDerivations = (derivations: unknown) =>
    checkFormDefinition({ ...definition, derivations } as never).map((i) => i.message);

  it('needs rules or parts, known parts with rules, and value or valueFrom', () => {
    const base = definition.derivations ?? [];
    expect(withDerivations(base)).toEqual([]);
    expect(withDerivations([...base, { id: 'leer', label: 'Leer' }])).toContain(
      'a derivation has either rules or parts',
    );
    expect(
      withDerivations([...base, { id: 'kaputt', label: 'K', parts: ['bgrKv', 'gibtsNicht'] }]),
    ).toContain('unknown derivation "gibtsNicht"');
    expect(
      withDerivations([
        ...base,
        { id: 'doppelt', label: 'D', parts: ['bgrKv', 'beitragsgruppen'] },
      ]),
    ).toContain('"beitragsgruppen" must be a derivation with rules');
    expect(
      withDerivations([...base, { id: 'wert', label: 'W', rules: [{ reason: 'ohne Wert' }] }]),
    ).toContain('a rule has either value or valueFrom');
    expect(
      withDerivations([
        ...base,
        { id: 'feld', label: 'F', rules: [{ valueFrom: 'agBefristet', reason: 'kein Text' }] },
      ]),
    ).toContain('"agBefristet" must be a top-level text or date field');
  });
});
