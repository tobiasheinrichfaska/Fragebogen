// Keyboard and screen reader help of the interview, audit 2026-12-23 cycle 3 (findings 1–3): the
// arrow keys choose in a table cell, a calendar's error is linked to it, the first step of a newly
// opened interview takes the lost focus. Rendered to markup; the screens are in tests/e2e.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FieldDefinition } from '../../src/logic/model';
import { answer, enterRole, startSession, stepsFor, type Session } from '../../src/logic/session';
import { FieldInput } from '../../src/ui/FieldInput';
import { takesStepFocus } from '../../src/ui/fieldKinds';
import { TableStep } from '../../src/ui/TableStep';
import { QUESTIONNAIRE_ID, tableForm } from '../support/sample';

// Shows what the radio group was given; its keys themselves are tests/static/radioGroup.test.ts.
vi.mock('../../src/ui/RadioButtons', () => ({
  RadioButtons: (props: { selectOnArrow?: boolean }) =>
    createElement('div', { 'data-select-on-arrow': String(props.selectOnArrow === true) }),
}));

const noop = () => undefined;

function tableSession(): Session {
  const form = tableForm();
  const started = enterRole(startSession(form, QUESTIONNAIRE_ID), 'person');
  if (!started.ok) throw new Error(started.message);
  const filled = answer(started.session, 'kinder', [
    { rowId: 'r1', kindName: 'Anna', kindGeburtsdatum: '01.02.2015', kindVerhaeltnis: null },
  ]);
  if (!filled.ok) throw new Error(filled.message);
  return { ...filled.session, stepKey: 'question:kinder' };
}

describe('arrow keys in a choice', () => {
  const choice: FieldDefinition = {
    id: 'verhaeltnis',
    role: 'person',
    type: 'choice',
    label: 'Verhältnis',
    required: false,
    purpose: 'Test',
    options: [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ],
  };
  const input = (extra: { selectOnArrow?: boolean }) =>
    renderToStaticMarkup(
      createElement(FieldInput, {
        field: choice,
        id: 'field-verhaeltnis',
        value: undefined,
        text: '',
        onText: noop,
        onChoose: noop,
        onSubmit: noop,
        ...extra,
      }),
    );

  it('only move the focus in the interview, where a choice moves on at once', () => {
    expect(input({})).toContain('data-select-on-arrow="false"');
  });

  it('choose where asked, and so in every choice cell of a table', () => {
    expect(input({ selectOnArrow: true })).toContain('data-select-on-arrow="true"');
    const session = tableSession();
    const field = session.form.definition.sections
      .flatMap((section) => section.fields)
      .find((candidate) => candidate.id === 'kinder');
    const step = stepsFor(session).find((candidate) => candidate.key === 'question:kinder');
    if (!field || step?.kind !== 'question') throw new Error('fixture changed');
    const markup = renderToStaticMarkup(
      createElement(TableStep, {
        session,
        field,
        step,
        steps: stepsFor(session),
        onSession: noop,
        onWarnings: noop,
        onTyped: noop,
      }),
    );
    expect(markup).toContain('data-select-on-arrow="true"');
    expect(markup).not.toContain('data-select-on-arrow="false"');
  });
});

describe('error message of a calendar', () => {
  const calendar: FieldDefinition = {
    id: 'abwesenheit',
    role: 'person',
    type: 'calendar',
    label: 'Abwesenheit',
    required: false,
    purpose: 'Test',
    monthFrom: 'monat',
    options: [{ id: 'urlaub', label: 'Urlaub' }],
  };
  const markup = (errorId?: string) =>
    renderToStaticMarkup(
      createElement(FieldInput, {
        field: calendar,
        id: 'field-abwesenheit',
        value: undefined,
        text: '',
        onText: noop,
        onChoose: noop,
        onSubmit: noop,
        context: { definition: tableForm().definition, data: { monat: '2026-11' } },
        ...(errorId === undefined ? {} : { errorId }),
      }),
    );

  it('marks the calendar invalid and described by the message while there is one', () => {
    const shown = markup('field-abwesenheit-error');
    expect(shown).toMatch(/<table[^>]*aria-invalid="true"/);
    expect(shown).toMatch(/<table[^>]*aria-describedby="field-abwesenheit-error"/);
    expect(markup()).not.toContain('aria-invalid');
  });
});

describe('focus of a step just shown', () => {
  it('goes to the heading of the first step when the focus was lost', () => {
    expect(takesStepFocus(true, true, false)).toBe(true);
  });

  it('never leaves a focus outside the interview, also on the first step', () => {
    expect(takesStepFocus(true, false, false)).toBe(false);
    expect(takesStepFocus(false, false, false)).toBe(false);
  });

  it('follows a later step from inside the interview or a lost focus', () => {
    expect(takesStepFocus(false, false, true)).toBe(true);
    expect(takesStepFocus(false, true, false)).toBe(true);
  });

  it('keeps a focus inside the interview where it is on the first step', () => {
    expect(takesStepFocus(true, false, true)).toBe(false);
  });
});
