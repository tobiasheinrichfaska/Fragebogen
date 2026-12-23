// Keyboard and screen reader help of the interview (audit 2026-12-23, findings 5 and 6): the radio
// group's keys, the one option Tab reaches, an error message linked to its field. The screens
// themselves are checked in tests/e2e/handtests/02_ausfuellen.spec.ts (MT-11, MT-12).
import { errorLink, radioKeyTarget, tabbableRadio } from '../../src/ui/fieldKinds';

describe('radio group keys', () => {
  it.each([
    ['ArrowDown', 0, 1],
    ['ArrowRight', 1, 2],
    ['ArrowDown', 2, 0],
    ['ArrowUp', 0, 2],
    ['ArrowLeft', 2, 1],
    ['Home', 2, 0],
    ['End', 0, 2],
  ])('%s from option %i of three goes to option %i', (key, index, target) => {
    expect(radioKeyTarget(key, index, 3)).toBe(target);
  });

  it('leaves every other key to the button (Space and Enter choose)', () => {
    for (const key of [' ', 'Enter', 'Tab', 'a']) expect(radioKeyTarget(key, 0, 3)).toBeUndefined();
    expect(radioKeyTarget('ArrowDown', 0, 0)).toBeUndefined();
  });

  it('lets Tab reach the focused, else the chosen, else the first option', () => {
    expect(tabbableRadio(2, 1)).toBe(2);
    expect(tabbableRadio(undefined, 1)).toBe(1);
    expect(tabbableRadio(undefined, -1)).toBe(0);
  });
});

describe('error message of a field', () => {
  it('marks the field invalid and described by the message while there is one', () => {
    expect(errorLink('field-x-error')).toEqual({
      'aria-invalid': true,
      'aria-describedby': 'field-x-error',
    });
    expect(errorLink(undefined)).toEqual({});
  });
});
