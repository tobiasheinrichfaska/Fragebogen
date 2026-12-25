// A message with its details, the one line the screens, the PDF and the check sheet share (audit
// 2026-12-23 cycle 5, finding 9).
import { firstNamed, shortened, withDetail } from './issues';

describe('withDetail', () => {
  it('adds the details in brackets, separated by commas', () => {
    expect(withDetail('Teil fehlt', ['Arbeitgeber'])).toBe('Teil fehlt (Arbeitgeber)');
    expect(withDetail('Teil fehlt', ['a', 'b', 'c'])).toBe('Teil fehlt (a, b, c)');
  });

  it('leaves the message alone without details', () => {
    expect(withDetail('Alles da', [])).toBe('Alles da');
  });

  it('keeps an empty detail as it is', () => {
    expect(withDetail('Leer', [''])).toBe('Leer ()');
  });
});

describe('firstNamed', () => {
  it('keeps a list of up to ten as it is and counts what a longer one leaves out', () => {
    const items = Array.from({ length: 12 }, (_, i) => `${i}`);
    expect(firstNamed([])).toEqual([]);
    expect(firstNamed(items.slice(0, 10))).toEqual(items.slice(0, 10));
    expect(firstNamed(items)).toEqual([...items.slice(0, 10), '… und 2 weitere']);
  });
});

describe('shortened', () => {
  it('cuts a longer text by characters, never inside one', () => {
    expect(shortened('abc', 3)).toBe('abc');
    expect(shortened('abcd', 3)).toBe('abc…');
    expect(shortened('\u{1F600}'.repeat(3), 3)).toBe('\u{1F600}'.repeat(3));
    expect(shortened('\u{1F600}'.repeat(4), 3)).toBe(`${'\u{1F600}'.repeat(3)}…`);
  });
});
