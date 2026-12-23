// A message with its details, the one line the screens, the PDF and the check sheet share (audit
// 2026-12-23 cycle 5, finding 9).
import { withDetail } from './issues';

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
