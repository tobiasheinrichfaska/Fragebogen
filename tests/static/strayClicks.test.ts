// Audit 2026-12-24: which click belongs to the page before (src/ui/strayClicks.ts); in the browser:
// tests/e2e/handtests/17_bedienung.spec.ts.
import { isStrayClick, isStrayKey } from '../../src/ui/strayClicks';

describe('isStrayClick', () => {
  it('drops the second click of a double click on a page just shown', () => {
    expect(isStrayClick(2, false, 150)).toBe(true);
    // Clicked while the page was still being drawn.
    expect(isStrayClick(2, false, -20)).toBe(true);
  });

  it('drops a second tap right after the page came, which counts as a single click', () => {
    expect(isStrayClick(1, true, 200)).toBe(true);
    expect(isStrayClick(1, true, 400)).toBe(false);
  });

  it('takes every other click', () => {
    expect(isStrayClick(1, false, 50)).toBe(false);
    // The keyboard, also right after a tap.
    expect(isStrayClick(0, true, 50)).toBe(false);
    // Quick clicks on a page that stays, e.g. on „+“ or a calendar day.
    expect(isStrayClick(3, false, 2000)).toBe(false);
    expect(isStrayClick(2, true, Infinity)).toBe(false);
  });
});

// Audit 2026-12-26: a second or held Enter on „PDF erstellen“ pressed „Ohne Kennwort“ in the dialog that
// had just opened, so the question was answered unseen.
describe('isStrayKey', () => {
  it('drops a second press on a button the app has just put the focus on', () => {
    expect(isStrayKey(0, 180, true)).toBe(true);
    expect(isStrayKey(0, 600, true)).toBe(false);
  });

  it('drops a key held since before the content came, wherever it goes', () => {
    expect(isStrayKey(520, 480, true)).toBe(true);
    expect(isStrayKey(2000, 1900, false)).toBe(true);
    // Held on a button that stays, such as „+“.
    expect(isStrayKey(2000, 60_000, false)).toBe(false);
  });

  it('takes a quick press where the person went, and the first press ever', () => {
    expect(isStrayKey(0, 50, false)).toBe(false);
    expect(isStrayKey(0, Infinity, false)).toBe(false);
  });
});
