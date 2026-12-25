// Personalfragebogen draft 1.4.0 (audit 2026-12-25): the help on the kind of employment and derivation
// rules that only ask for a check. The cases with their proposals and hints lie in
// tests/faelle/personalfragebogen/.
import { describeRule } from '../../src/logic/derivations';
import { checkFormDefinition } from '../../src/logic/formDefinition';
import { form } from '../support/svRegeln';

it('the help on the kind of employment does not say that the pay alone decides (GfR 2026 B 2.3)', () => {
  const help = form.definition.sections
    .flatMap((section) => section.fields)
    .find((field) => field.id === 'agBeschaeftigungsart')?.help;
  expect(help).toContain('höchstens drei Monate');
});

describe('a rule without a value of its own', () => {
  const { definition } = form;
  const table = (rules: unknown[]) =>
    checkFormDefinition({
      ...definition,
      derivations: [...(definition.derivations ?? []), { id: 'neu', label: 'Neu', rules }],
    } as never).map((issue) => issue.message);
  const when = { field: 'status', equals: 'schueler' };

  it('asks for a check and says when', () => {
    expect(
      table([
        { reason: 'Zweifel', when, check: true },
        { value: '1', reason: 'sonst' },
      ]),
    ).toEqual([]);
    for (const rule of [
      { reason: 'Zweifel', when },
      { reason: 'Zweifel', check: true },
    ]) {
      expect(table([rule])).toContain('a rule has either value or valueFrom');
    }
    expect(describeRule({ reason: 'Zweifel.', when, check: true } as never, definition)).toMatch(
      /^nur prüfen, .*Zweifel\.$/,
    );
  });
});
