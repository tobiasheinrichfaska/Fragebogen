import { QUESTIONNAIRE_ID, fill, linkedForm, ok } from '../../tests/support/sample';
import {
  applyMasterData,
  holdsOtherMasterData,
  joinedMasterData,
  masterDataForRole,
  masterDataOf,
  masterDataRoleLabels,
  masterDataRolesText,
} from './masterData';
import { masterDataFragment } from './masterDataLink';
import type { FieldDefinition, FormDefinition, Questionnaire } from './model';
import { createQuestionnaire, currentPart, markPreset, startPart } from './questionnaire';

const form = linkedForm();
const { definition } = form;

function employerDraft(values: Readonly<Record<string, unknown>> = {}): Questionnaire {
  const q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber'));
  return fill(q, 'arbeitgeber', values, form);
}

const dataOf = (q: Questionnaire) => currentPart(q, 'arbeitgeber')?.data ?? {};

describe('masterDataOf', () => {
  it("collects the role's answered master data by key", () => {
    const q = employerDraft({ agFirma: ' Beispiel   GmbH ', agNachname: 'Musterfrau' });
    expect(masterDataOf(definition, 'arbeitgeber', dataOf(q))).toEqual({ firma: 'Beispiel GmbH' });
  });

  it('leaves out unanswered fields and fields without a key', () => {
    expect(masterDataOf(definition, 'arbeitgeber', dataOf(employerDraft()))).toEqual({});
    expect(masterDataOf(definition, 'person', { nachname: 'Musterfrau' })).toEqual({});
  });

  // Audit 2026-12-24: a crafted file with an object as the value blanked the page, because the link
  // for next time refuses what is no text while the summary is drawn.
  it.each([[{ a: 'b' }], [[{ a: 'b' }]], [[]], [['x', null]], ['']])(
    'leaves out a stored value a link cannot carry: %j',
    (value) => {
      const data = { ...dataOf(employerDraft()), agFirma: value };
      const collected = masterDataOf(definition, 'arbeitgeber', data);
      expect(collected).toEqual({});
      expect(masterDataFragment(collected).ok).toBe(true);
    },
  );
});

describe('masterDataRoleLabels', () => {
  // 2026-11-05: the link texts said "beim Arbeitgeber" also for the Kanzlei's SEPA-Mandat.
  it('names the roles whose fields carry master data, in role order', () => {
    expect(masterDataRoleLabels(definition)).toEqual(['Arbeitgeber']);
    expect(masterDataRolesText(definition)).toBe('„Arbeitgeber“');
  });

  // Audit 2026-12-25: the start said a link with only another form's data had something for this one.
  it('names only the roles a given link has data for', () => {
    expect(masterDataRolesText(definition, { firma: 'Beispiel Bau GmbH' })).toBe('„Arbeitgeber“');
    expect(masterDataRolesText(definition, { andererSchluessel: 'x' })).toBe('');
    expect(masterDataRolesText(definition, {})).toBe('');
  });

  it('joins two roles and names none for a form without master data', () => {
    // Every field a key: the person and the employer carry master data, the guardian has no fields.
    const both: FormDefinition = {
      ...definition,
      sections: definition.sections.map((section) => ({
        ...section,
        fields: section.fields.map((field) => ({ ...field, masterData: `k${field.id}` })),
      })),
    };
    expect(masterDataRolesText(both)).toBe('„Beschäftigte Person“ und „Arbeitgeber“');
    const none: FormDefinition = {
      ...definition,
      sections: definition.sections.map((section) => ({
        ...section,
        fields: section.fields.map(
          (field) =>
            Object.fromEntries(
              Object.entries(field).filter(([key]) => key !== 'masterData'),
            ) as unknown as FieldDefinition,
        ),
      })),
    };
    expect(masterDataRoleLabels(none)).toEqual([]);
    expect(masterDataRolesText(none)).toBe('');
  });
});

describe('applyMasterData', () => {
  it('fills empty fields and ignores keys of other forms', () => {
    const result = applyMasterData(employerDraft(), form, 'arbeitgeber', {
      firma: 'Beispiel GmbH',
      kostenstelle: '4711',
    });
    if (!result.ok) throw new Error(result.code);
    expect([result.applied, result.kept, result.skipped]).toEqual([['agFirma'], [], []]);
    expect(dataOf(result.questionnaire).agFirma).toBe('Beispiel GmbH');
  });

  it('keeps an answer already given', () => {
    const result = applyMasterData(employerDraft({ agFirma: 'Andere GmbH' }), form, 'arbeitgeber', {
      firma: 'Beispiel GmbH',
    });
    if (!result.ok) throw new Error(result.code);
    expect([result.applied, result.kept]).toEqual([[], ['agFirma']]);
    expect(dataOf(result.questionnaire).agFirma).toBe('Andere GmbH');
  });

  it('reports a remembered value the form refuses, with its reason', () => {
    const result = applyMasterData(employerDraft(), form, 'arbeitgeber', { firma: 42 });
    if (!result.ok) throw new Error(result.code);
    expect(result.skipped).toEqual([
      { fieldId: 'agFirma', key: 'firma', code: 'invalidValue', detail: ['agFirma', 'value.type'] },
    ]);
    expect(dataOf(result.questionnaire).agFirma).toBeUndefined();
  });

  it('normalises remembered text exactly like typed input', () => {
    const result = applyMasterData(employerDraft(), form, 'arbeitgeber', {
      firma: ' Beispiel\tGmbH ',
    });
    if (!result.ok) throw new Error(result.code);
    expect(dataOf(result.questionnaire).agFirma).toBe('Beispiel GmbH');
  });

  it('round-trips what masterDataOf returned', () => {
    const remembered = masterDataOf(
      definition,
      'arbeitgeber',
      dataOf(employerDraft({ agFirma: 'Beispiel GmbH' })),
    );
    const result = applyMasterData(employerDraft(), form, 'arbeitgeber', remembered);
    if (!result.ok) throw new Error(result.code);
    expect(masterDataOf(definition, 'arbeitgeber', dataOf(result.questionnaire))).toEqual(
      remembered,
    );
  });

  it.each<[string, unknown]>([
    ['an array', []],
    ['null', null],
    ['a string', 'firma'],
  ])('refuses %s as record', (_label, stored) => {
    expect(applyMasterData(employerDraft(), form, 'arbeitgeber', stored)).toEqual({
      ok: false,
      code: 'invalidRecord',
    });
  });

  it('needs an open draft of the role', () => {
    const q = createQuestionnaire(QUESTIONNAIRE_ID, form);
    expect(applyMasterData(q, form, 'arbeitgeber', { firma: 'Beispiel GmbH' })).toEqual({
      ok: false,
      code: 'noDraft',
    });
  });
});

// Audit 2026-12-25: a link fills a questionnaire continued in the browser unless it may be another
// firm's.
describe('holdsOtherMasterData', () => {
  const record = { firma: ' Beispiel  GmbH ' };

  it('says no while nothing contradicts the record, also with the same value typed otherwise', () => {
    const begun = createQuestionnaire(QUESTIONNAIRE_ID, form);
    expect(holdsOtherMasterData(begun, form, record)).toBe(false);
    expect(holdsOtherMasterData(employerDraft(), form, record)).toBe(false);
    const same = employerDraft({ agFirma: 'Beispiel GmbH' });
    expect(holdsOtherMasterData(same, form, record)).toBe(false);
  });

  it('says yes for another answer and for the value of another link', () => {
    const typed = employerDraft({ agFirma: 'Andere GmbH' });
    expect(holdsOtherMasterData(typed, form, record)).toBe(true);
    const filled = applyMasterData(employerDraft(), form, 'arbeitgeber', { firma: 'Andere GmbH' });
    if (!filled.ok) throw new Error(filled.code);
    expect(holdsOtherMasterData(filled.questionnaire, form, record)).toBe(true);
  });

  it('leaves aside what the record lacks or the field refuses, and the preselection of the form', () => {
    const q = employerDraft({ agFirma: 'Andere GmbH' });
    expect(holdsOtherMasterData(q, form, { kostenstelle: '4711' })).toBe(false);
    expect(holdsOtherMasterData(q, form, { firma: 42 as never })).toBe(false);
    const preset = markPreset(q, 'arbeitgeber', 'agFirma', 'initial');
    expect(holdsOtherMasterData(preset, form, record)).toBe(false);
  });
});

// Audit 2026-12-25: „Fortsetzen“ after opening another link of the same firm, or one that only opens a
// form, dropped the link the questionnaire was begun with without a word.
describe('joinedMasterData', () => {
  const kept = { firma: 'Beispiel GmbH', lohnsteuerMinijob: 'pauschal2' };
  const begun = createQuestionnaire(QUESTIONNAIRE_ID, form);
  const changed = employerDraft({ agFirma: 'Andere GmbH' });

  it('goes on with the kept link and adds what the link of this visit brings', () => {
    expect(joinedMasterData(kept, {}, begun, form)).toEqual(kept);
    expect(joinedMasterData(kept, { firma: 'Beispiel GmbH' }, begun, form)).toEqual(kept);
    const more = { firma: 'Beispiel GmbH', kostenstelle: '4711' };
    expect(joinedMasterData(kept, more, begun, form)).toEqual({ ...kept, ...more });
  });

  it('does not mind an answer the person changed after the kept link had filled it', () => {
    expect(joinedMasterData(kept, { firma: 'Beispiel GmbH' }, changed, form)).toEqual(kept);
  });

  it('joins nothing when the links or an answer the kept link knows nothing of contradict', () => {
    expect(joinedMasterData(kept, { firma: 'Andere GmbH' }, begun, form)).toBeUndefined();
    const { lohnsteuerMinijob } = kept;
    const link = { firma: 'Beispiel GmbH' };
    expect(joinedMasterData({ lohnsteuerMinijob }, link, changed, form)).toBeUndefined();
  });
});

describe('masterDataForRole', () => {
  it('tells whether the record has a value for a question of the role', () => {
    const record = { firma: 'Beispiel GmbH' };
    expect(masterDataForRole(definition, 'arbeitgeber', record)).toBe(true);
    expect(masterDataForRole(definition, 'person', record)).toBe(false);
    expect(masterDataForRole(definition, 'arbeitgeber', { kostenstelle: '4711' })).toBe(false);
  });
});
