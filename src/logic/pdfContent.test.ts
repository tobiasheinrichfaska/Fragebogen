// What the readable part of the PDF shows besides the answers (moved out of src/io/pdfWriter.ts,
// audit 2026-12-23 cycle 3 finding 6). Fictitious fixture form.
import {
  beispielForm,
  fill,
  ok,
  PERSON_VALUES,
  personSealInput,
  personSigned,
  QUESTIONNAIRE_ID,
  twoRoles,
} from '../../tests/support/sample';
import { definitionHash, type RegisteredForm } from './formRegistry';
import type { InfoBlock } from './model';
import { printedNotices, shadedRoleLabels } from './pdfContent';
import { createQuestionnaire, sealPart, startPart } from './questionnaire';

describe('shadedRoleLabels', () => {
  it('names the other roles whose answers are printed, never the first role', () => {
    expect(shadedRoleLabels(beispielForm().definition, twoRoles())).toEqual(['Arbeitgeber']);
  });

  it('names none while only the first role has answered', () => {
    expect(shadedRoleLabels(beispielForm().definition, personSigned())).toEqual([]);
  });
});

describe('printedNotices', () => {
  const notice = (id: string, role: string, extra: Partial<InfoBlock> = {}): InfoBlock => ({
    id,
    role,
    title: id,
    text: 'Erfundener Hinweistext für Tests.',
    asOf: '2026-10-29',
    acknowledgement: 'read',
    ...extra,
  });
  function withNotices(): RegisteredForm {
    const definition = structuredClone(beispielForm().definition);
    definition.version = '1.9.0';
    definition.infoBlocks.push(
      notice('nebenjob', 'person', { showIf: { field: 'weitereBeschaeftigung', equals: true } }),
      notice('ohneNebenjob', 'person', {
        showIf: { field: 'weitereBeschaeftigung', equals: false },
      }),
      notice('vertretungHinweis', 'vertretung'),
      notice('agHinweis', 'arbeitgeber', { acknowledgement: 'paperHandout' }),
    );
    return { definition, definitionHash: definitionHash(definition) };
  }
  const form = withNotices();
  const ids = (notices: ReturnType<typeof printedNotices>) =>
    notices.map((n) => [n.block.id, n.roleLabel, n.acknowledged]);

  it('prints what applied to the sealed answers, with whose confirmation', () => {
    let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'person'));
    q = fill(q, 'person', PERSON_VALUES, form);
    q = ok(
      sealPart(q, form, 'person', personSealInput({ acknowledged: ['datenschutz', 'nebenjob'] })),
    );
    // No guardian for an adult; a condition that does not hold prints nothing.
    expect(ids(printedNotices(form.definition, q))).toEqual([
      ['datenschutz', 'Beschäftigte Person', true],
      ['nebenjob', 'Beschäftigte Person', true],
      ['agHinweis', 'Arbeitgeber', false],
    ]);
  });

  it('leaves a conditional notice out while its role has no sealed part', () => {
    const empty = createQuestionnaire(QUESTIONNAIRE_ID, form);
    const printed = ids(printedNotices(form.definition, empty)).map(([id]) => id);
    expect(printed).toContain('datenschutz');
    expect(printed).toContain('agHinweis');
    expect(printed).not.toContain('nebenjob');
    expect(printed).not.toContain('ohneNebenjob');
  });
});
