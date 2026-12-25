// A signature line stays on one page with its picture, note and hash.
// Tried over a whole sweep: one line more each time moves the text over the end of a page (audit
// 2026-11-16). The sweeps stand in files of their own, because a file runs in one piece and
// measuring the coverage slows them down many times; the single cases are in pdfLongValues.test.ts.
import { writeQuestionnairePdf } from '../../src/io/pdfWriter';
import { CREATED, FONTS } from '../support/pdfLongValues';
import { pieces } from '../support/pdfPieces';
import { guardianForm, minorWithGuardian } from '../support/sample';
import { completeSofortmeldung, sofortmeldung } from '../support/sofortmeldungSession';

describe('a signature at the end of a page', () => {
  // Audit 2026-11-16, round 5: a drawn signature with its system note and hash takes about 140 pt,
  // only 110 were kept free, so its head or its note ended up alone. The Kanzlei name in the header
  // moves the signature lines down line by line.
  // Loop 6: also the heading with the first block, and a second drawn block (the guardian's) —
  // in the Sofortmeldung the drawn block is the first, so the heading's rule hid the block's own.
  it.each([
    ['the Sofortmeldung', () => completeSofortmeldung().questionnaire, sofortmeldung],
    ['a minor and the guardian, both drawn', minorWithGuardian, guardianForm()],
  ] as const)(
    'keeps every signature line with its picture, note and hash on one page: %s',
    async (_label, questionnaireOf, form) => {
      const questionnaire = questionnaireOf();
      const torn: string[] = [];
      for (let lines = 0; lines <= 70; lines++) {
        const written = await writeQuestionnairePdf(
          {
            questionnaire,
            form,
            origin: 'published',
            config: { kanzleiName: Array.from({ length: lines + 1 }, () => 'Kanzlei').join('\n') },
            created: CREATED,
          },
          FONTS,
        );
        const found = await pieces(written.bytes);
        // The signature lines, before the Prüfblatt (its hashes are no signature's).
        const check = found.find((piece) => piece.text.startsWith('Prüfblatt'))?.page ?? Infinity;
        const before = found.filter((piece) => piece.page < check);
        const heads = before.filter((piece) => /^\[\d+\] /.test(piece.text));
        const hashes = before.filter((piece) => /^SHA-256( |$)/.test(piece.text));
        const heading = before.find((piece) => piece.text === 'Unterschriften und Abschlüsse');
        expect(heads.length, `${lines} lines`).toBeGreaterThan(1);
        if (heading?.page !== heads[0]?.page) torn.push(`${lines} lines: heading alone`);
        heads.forEach((head, i) => {
          if (hashes[i]?.page !== head.page) torn.push(`${lines} lines: ${head.text.slice(0, 30)}`);
        });
      }
      expect(torn).toEqual([]);
    },
    300_000,
  );
});
