// The strict decoder on hostile input: a crafted file or link must not block the tab or fill the
// memory (audit 2026-12-24).
import { Decoder, MAX_ISSUES } from './decode';
import { normalizeText } from './normalize';
import { decodeQuestionnaire } from './questionnaireFile';

describe('Decoder', () => {
  it('collects no more than the first issues of a file full of them', () => {
    const d = new Decoder();
    d.array(Array.from({ length: 5000 }), '$', (_, path) => d.string(1, path));
    expect(d.issues).toHaveLength(MAX_ISSUES);
    expect(d.issues[0]).toEqual({ path: '$[0]', message: 'expected a string' });
    expect(decodeQuestionnaire({ receipts: Array.from({ length: 5000 }, () => ({})) })).toEqual({
      ok: false,
      issues: expect.objectContaining({ length: MAX_ISSUES }) as unknown,
    });
  });

  it('refuses a long run of combining marks instead of sorting it', () => {
    const d = new Decoder();
    const value = `a${'\u0301'.repeat(20)}${'\u0316'.repeat(20)}`;
    expect(d.string(value, '$.station')).toBeUndefined();
    expect(d.issues).toEqual([{ path: '$.station', message: 'has too many combining marks' }]);
  });

  it('refuses such a run in an answer as well', () => {
    const data = { name: `a${'\u0301'.repeat(20)}${'\u0316'.repeat(20)}` };
    const result = decodeQuestionnaire({ parts: { person: [{ role: 'person', data }] } });
    expect(!result.ok && result.issues).toContainEqual({
      path: '$.parts.person[0].data.name',
      message: 'has too many combining marks',
    });
  });

  it('accepts every text the normalisation lets through', () => {
    // U+0344 becomes two marks, so 20 of them are 40 once normalised.
    for (const mark of ['\u0301', '\u0316', '\u0344']) {
      for (const count of [1, 14, 15, 16, 20, 29, 30, 31, 32]) {
        const typed = normalizeText(`e${mark.repeat(count)}`);
        if (!typed.ok) continue;
        const d = new Decoder();
        expect(d.string(typed.value, '$')).toBe(typed.value);
      }
    }
  });
});
