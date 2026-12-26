// The hand-over screen with entries of the Kanzlei (audit 2026-12-26): the KK-Nr. typed for one insurer
// stayed in its box after a newer version of the person named another one. Fictitious mapping and data.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseExportMappings } from '../../src/logic/exportMapping';
import { answersBeside } from '../../src/logic/lugImport';
import type { Questionnaire } from '../../src/logic/model';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { LugExport } from '../../src/ui/LugExport';
import mappingsRaw from '../fixtures/export/beispiel.json';
import { formVersion } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = formVersion('personalfragebogen', '1.0.0');
const { definition } = form;
const parsed = parseExportMappings(structuredClone(mappingsRaw));
if (!parsed.ok || !parsed.mappings[0]) throw new Error('fixture mapping does not decode');
const mapping = parsed.mappings[0];

function insuredWith(krankenkasse: string): Questionnaire {
  let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'person'));
  for (const [id, value] of [
    ['krankenversicherung', 'gesetzlich'],
    ['krankenkasse', krankenkasse],
  ] as const) {
    q = ok(setValue(q, form, 'person', id, value));
  }
  return q;
}

it('shows an entry only while its answer stands, and says when it no longer counts', () => {
  const before = insuredWith('Muster-BKK');
  const beside = answersBeside(before, definition, mapping)['kasse'] ?? '';
  const entries = {
    mandant: '1',
    employeeNumber: '7',
    inputs: { kasse: { text: '12345678', beside } },
  };
  const shown = (questionnaire: Questionnaire) =>
    renderToStaticMarkup(
      createElement(LugExport, {
        questionnaire,
        definition,
        mapping,
        entries,
        onEntries: () => undefined,
      }),
    );
  expect(shown(before)).toContain('value="12345678 – Muster-BKK"');
  expect(shown(before)).not.toContain('gilt nicht mehr');
  const after = shown(insuredWith('Eine andere Kasse'));
  expect(after).not.toContain('value="12345678');
  expect(after).toContain('Ihr Eintrag „12345678“ gehörte zu einer früheren Angabe');
});
