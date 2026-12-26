// Several preselected questions on one page and a skip at every question (Tobias 2026-12-26: „immer noch
// Angaben, die man nicht leer überspringen kann“), on the Personalfragebogen 1.6.0.
import { parseFormDefinition } from '../../src/logic/formDefinition';
import { fieldsOnPage, interviewSteps, stepAfter, stepBefore } from '../../src/logic/interview';
import type { FormDefinition } from '../../src/logic/model';
import { currentPart, presetOf } from '../../src/logic/questionnaire';
import {
  answer,
  currentStep,
  deferEmptied,
  deferPage,
  editFromSummary,
  enterRole,
  goTo,
  nextStep,
  previousStep,
  seal,
  skipToMissing,
  startSession,
  stepsFor,
  summaryOf,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { formVersion } from '../support/formFiles';
import { NONCE_EMPLOYER, note, QUESTIONNAIRE_ID } from '../support/sample';

const form = formVersion('personalfragebogen', '1.6.0');
const page = form.definition.jointPages?.[0];
if (!page) throw new Error('no joint page');
const [first = '', second = ''] = page.fields;
const last = page.fields.at(-1) ?? '';

const must = (result: SessionResult): Session => {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
};
const employer = () => must(enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber'));
const onPage = () => goTo(employer(), `question:${first}`);
const partOf = (s: Session) => currentPart(s.questionnaire, 'arbeitgeber');

describe('a joint page is one screen', () => {
  it('is entered at its first question and left past its last, both ways', () => {
    const steps = stepsFor(employer());
    const after = steps[steps.findIndex((step) => step.key === `question:${last}`) + 1];
    const before = steps[steps.findIndex((step) => step.key === `question:${first}`) - 1];
    for (const id of page.fields) {
      expect(stepAfter(steps, `question:${id}`)?.key).toBe(after?.key);
      expect(stepBefore(steps, `question:${id}`)?.key).toBe(before?.key);
      expect(fieldsOnPage(form.definition, id)).toEqual(page.fields);
    }
    expect(stepBefore(steps, after?.key ?? '')?.key).toBe(`question:${first}`);
    expect(currentStep(nextStep(onPage()))?.key).toBe(after?.key);
    expect(currentStep(previousStep(nextStep(onPage())))?.key).toBe(`question:${first}`);
  });

  it('is changed from the summary as a whole, then leads back there', () => {
    const edited = editFromSummary(employer(), second);
    expect(edited.editing).toEqual(page.fields);
    const answered = must(answer(edited, 'agPrivathaushalt', true));
    expect(currentStep(nextStep(answered))?.kind).toBe('summary');
    // A question the change opens comes first, though it stands elsewhere.
    const opened = nextStep(must(answer(edited, 'agLandwirtschaft', true)));
    expect(currentStep(opened)?.key).toBe('question:agFamilieLandwirtschaft');
  });

  it('is skipped with its preselections, an answer somebody gave stays', () => {
    const answered = must(answer(onPage(), second, true));
    const skipped = must(deferPage(answered, page));
    const part = partOf(skipped);
    expect(part?.data[second]).toBe(true);
    const others = page.fields.filter((id) => id !== second);
    expect(others.map((id) => part?.data[id] ?? null)).toEqual(others.map(() => null));
    expect(part?.deferred).toEqual(expect.arrayContaining(others));
    // The summary names each, and catching up stops at the page once.
    expect(summaryOf(skipped)?.deferred).toEqual(expect.arrayContaining(others));
    const steps = stepsFor(skipped);
    const caught = skipToMissing(goTo(skipped, steps[0]?.key ?? ''));
    expect(currentStep(caught)).toBeDefined();
  });
});

describe('every question can be skipped, but none is left open at the end', () => {
  it('takes a preselected answer out and asks for it before the part is closed', () => {
    const start = employer();
    const preset = stepsFor(start).flatMap((step) =>
      step.kind === 'question' &&
      step.required &&
      presetOf(partOf(start), step.fieldId) === 'initial'
        ? [step.fieldId]
        : [],
    );
    expect(preset.length).toBeGreaterThan(5);
    for (const id of preset) {
      const skipped = must(deferEmptied(start, id));
      expect(partOf(skipped)?.data[id] ?? null, id).toBeNull();
      expect(summaryOf(skipped)?.missingRequired, id).toContain(id);
      const now = { local: '2026-12-26T10:00:00.000+01:00', utc: '2026-12-26T09:00:00.000Z' };
      const request = { nonce: NONCE_EMPLOYER, systemNote: note(now.local, now.utc, []), now };
      const sealed = seal(skipped, request);
      expect(sealed.ok, id).toBe(false);
    }
  });
});

describe('definition rules', () => {
  const changed = (change: (raw: FormDefinition) => void): string => {
    const raw = structuredClone(form.definition);
    change(raw);
    const parsed = parseFormDefinition(raw);
    return parsed.ok ? '' : parsed.issues.map((one) => `${one.path} ${one.message}`).join('\n');
  };
  const pageOf = (raw: FormDefinition) => {
    const own = raw.jointPages?.[0];
    if (!own) throw new Error('no page');
    return own;
  };
  const fieldIn = (raw: FormDefinition, id: string) => {
    const field = raw.sections.flatMap((s) => s.fields).find((one) => one.id === id);
    if (!field) throw new Error(id);
    return field;
  };

  it.each<[string, (raw: FormDefinition) => void, RegExp]>([
    ['an unknown field', (raw) => (pageOf(raw).fields = [first, 'gibtEsNicht']), /unknown field/],
    ['a single question', (raw) => (pageOf(raw).fields = [first]), /fields/],
    ['another order', (raw) => pageOf(raw).fields.reverse(), /must follow each other/],
    ['a text field', (raw) => (pageOf(raw).fields = ['agFirma', first]), /yes\/no or choice/],
    [
      'no preselection',
      (raw) => Reflect.deleteProperty(fieldIn(raw, first), 'initial'),
      /needs a preselection/,
    ],
    [
      'a condition',
      (raw) => Object.assign(fieldIn(raw, second), { showIf: { field: first, equals: true } }),
      /must always be asked/,
    ],
    [
      'a question twice',
      (raw) => raw.jointPages?.push({ ...pageOf(raw), id: 'nochmal' }),
      /is on a joint page already/,
    ],
    ['an unknown first role', (raw) => (raw.startsWith = 'niemand'), /unknown role/],
    [
      'a first role that is not always needed',
      (raw) => (raw.startsWith = 'vertretung'),
      /does not take part/,
    ],
    ['an unknown sheet', (raw) => (fieldIn(raw, first).handout = 'gibtEsNicht'), /unknown notice/],
    [
      'the sheet of a notice without its text',
      (raw) => {
        const notice = raw.infoBlocks.find((block) => block.role === 'person');
        fieldIn(raw, first).handout = notice?.id ?? '';
      },
      /has no text for a sheet/,
    ],
  ])('refuses %s', (_name, change, message) => {
    expect(changed(change)).toMatch(message);
  });

  it('leaves forms without a joint page as they were', () => {
    const old = formVersion('personalfragebogen', '1.5.0').definition;
    expect(fieldsOnPage(old, first)).toEqual([first]);
    const steps = interviewSteps(old, 'arbeitgeber', { data: {} } as never);
    expect(steps.some((step) => step.kind === 'question' && step.joint !== undefined)).toBe(false);
  });
});
