// The rules of a derivation are checked like hints (Tobias 2026-10-30). The proposals of the
// Personengruppe for given answers stand as cases in tests/faelle/personalfragebogen/.
import { join } from 'node:path';
import { checkFormDefinition } from '../../src/logic/formDefinition';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';

const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));

it('checks the rules of a derivation like hints', () => {
  const d = structuredClone(form.definition);
  const rules = d.derivations?.[0]?.rules;
  if (!rules) throw new Error('form changed');
  rules.unshift({ value: 'x', reason: 'x', when: { field: 'gibtEsNicht', equals: true } });
  d.derivations?.push({ ...(d.derivations[0] ?? { id: '', label: '', rules: [] }) });
  expect(checkFormDefinition(d).map((issue) => `${issue.path} ${issue.message}`)).toEqual(
    expect.arrayContaining([
      expect.stringContaining('$.derivations[0].rules[0].when.field unknown field "gibtEsNicht"'),
      expect.stringContaining('duplicate derivation id "personengruppe"'),
    ]),
  );
});
