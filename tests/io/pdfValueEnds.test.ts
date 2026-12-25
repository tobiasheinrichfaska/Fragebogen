// A short value and the first footnote of a later version stay whole.
// Tried over a whole sweep: one line more each time moves the text over the end of a page (audit
// 2026-11-16). The sweeps stand in files of their own, because a file runs in one piece and
// measuring the coverage slows them down many times; the single cases are in pdfLongValues.test.ts.
import { writeQuestionnairePdf } from '../../src/io/pdfWriter';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { createQuestionnaire, sealPart, startPart } from '../../src/logic/questionnaire';
import beispiel from '../fixtures/forms/beispiel/1.0.0.json';
import { registeredFrom } from '../support/formFiles';
import { CREATED, FONTS, pdfWith, readable } from '../support/pdfLongValues';
import { pieces } from '../support/pdfPieces';
import {
  fill,
  NONCE_PERSON_V2,
  note,
  ok,
  PERSON_VALUES,
  personSealInput,
  QUESTIONNAIRE_ID,
  withEmployer,
} from '../support/sample';

describe('a value at the end of a page', () => {
  it('moves a value that fits on a page as a whole instead of breaking it', async () => {
    // More wage types further up move the Besonderheiten line by line over the end of a page.
    for (let count = 1; count <= 24; count++) {
      const wageTypes = Array.from({ length: count }, (_, i) => `${1000 + i} Lohnart ${i + 1}`);
      const text = await readable(
        await pdfWith(3, 'Absatz A\nAbsatz B\nAbsatz C', wageTypes.join('\n')),
      );
      expect(text, `${count} wage types`).not.toContain('Besonderheiten (Fortsetzung)');
    }
  }, 120_000);

  // Audit 2026-11-16, round 5: the room kept under „Abweichende Unterschriftsdaten“ for its first
  // footnote was in no test. Loop 6: the whole footnote stays with it, not only its first line — a
  // long role label makes the footnote four lines, so the sweep cannot step over the break.
  it('keeps „Abweichende Unterschriftsdaten“ with its whole first footnote', async () => {
    const raw = structuredClone(beispiel) as { roles: { id: string; label: string }[] };
    const person = raw.roles.find((role) => role.id === 'person');
    if (person)
      person.label = `Beschäftigte Person ${'mit einer sehr langen Bezeichnung '.repeat(6)}`.trim();
    const form: RegisteredForm = registeredFrom(raw);
    let q = createQuestionnaire(QUESTIONNAIRE_ID, form);
    q = ok(startPart(q, form, 'person'));
    q = fill(q, 'person', PERSON_VALUES, form);
    q = ok(
      sealPart(
        q,
        form,
        'person',
        personSealInput({ signature: { method: 'typed', name: 'Erika Musterfrau' } }),
      ),
    );
    q = withEmployer(q, form);
    q = ok(startPart(q, form, 'person'));
    q = fill(q, 'person', { bemerkungen: 'Korrigierte Bemerkung' }, form);
    const questionnaire = ok(
      sealPart(
        q,
        form,
        'person',
        personSealInput({
          nonce: NONCE_PERSON_V2,
          systemNote: note('2026-10-31T11:00:00.000+01:00', '2026-10-31T10:00:00.000Z', ['touch']),
        }),
      ),
    );
    const torn: string[] = [];
    let crossed = false;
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
      const start = found.findIndex((piece) => piece.text === 'Abweichende Unterschriftsdaten');
      const end = found.findIndex(
        (piece, i) => i > start && /Unterschriftszeile \d+\.$/.test(piece.text),
      );
      expect(start, `${lines} lines`).toBeGreaterThanOrEqual(0);
      expect(end - start, `${lines} lines: a footnote of several lines`).toBeGreaterThan(2);
      const pages = new Set(found.slice(start, end + 1).map((piece) => piece.page));
      if (pages.size > 1) torn.push(`${lines} lines`);
      if ((found[start]?.page ?? 0) > 1) crossed = true;
    }
    // The sweep moved the heading over a page break at least once.
    expect(crossed).toBe(true);
    expect(torn).toEqual([]);
  }, 300_000);
});
