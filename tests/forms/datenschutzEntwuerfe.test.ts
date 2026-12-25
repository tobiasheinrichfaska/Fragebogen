// SEPA-Mandat draft 1.3.0 and Zustimmung draft 1.2.0 (Tobias 2026-12-25) against their published
// predecessors: the privacy notices name the right to data portability (Art. 13 Abs. 2 Buchst. b, Art.
// 20 DSGVO) and when the browser memory is deleted; the Zustimmung says truthfully who sees the
// restrictions of the Kanzlei (the check hint itself: vorlageNachUnterschrift.test.ts).
import { fieldsById } from '../../src/logic/form';
import type { FormDefinition } from '../../src/logic/model';
import { formVersion } from '../support/formFiles';

const sepa = formVersion('sepa-mandat', '1.3.0').definition;
const sepaBefore = formVersion('sepa-mandat', '1.2.0').definition;
const zustimmung = formVersion('steuerfreigabe', '1.2.0').definition;
const zustimmungBefore = formVersion('steuerfreigabe', '1.1.0').definition;

const SEPA_NOTICES = ['datenschutz', 'datenschutzMitinhaber'];
const ZUSTIMMUNG_NOTICES = ['agbDatenschutz', 'ehegatteAgbDatenschutz'];
const notice = (d: FormDefinition, id: string) => d.infoBlocks.find((b) => b.id === id)?.text ?? '';

/** The new notice with the two changed sentences put back. */
const asBefore = (text: string) =>
  text
    .replace(/ und, soweit die Verarbeitung auf einem Vertrag [^.]*\(Art\. 20 DSGVO\)\./, '.')
    .replace('; sonst wird er nach 7 Tagen beim nächsten Öffnen gelöscht.', ', höchstens 7 Tage.');

describe.each([
  ['SEPA-Mandat 1.3.0', sepa, sepaBefore, SEPA_NOTICES],
  ['Zustimmung 1.2.0', zustimmung, zustimmungBefore, ZUSTIMMUNG_NOTICES],
] as const)('%s: privacy notices', (_name, now, before, ids) => {
  it.each(ids)(
    '%s names Art. 20 DSGVO and the deletion at the next opening, nothing else',
    (id) => {
      const text = notice(now, id);
      expect(notice(before, id)).not.toContain('Art. 20 DSGVO');
      expect(text).toMatch(
        /soweit die Verarbeitung auf einem Vertrag mit der Kanzlei beruht, das Recht, [^.]* maschinenlesbaren Format zu erhalten \(Art\. 20 DSGVO\)\./,
      );
      expect(text).toContain('sonst wird er nach 7 Tagen beim nächsten Öffnen gelöscht.');
      expect(asBefore(text)).toBe(notice(before, id));
    },
  );
});

const rest = (d: FormDefinition, notices: readonly string[]) => ({
  ...d,
  version: '',
  revised: '',
  infoBlocks: d.infoBlocks.map((block) =>
    notices.includes(block.id) ? { ...block, text: '', asOf: '' } : block,
  ),
});

it('the SEPA-Mandat 1.3.0 differs from 1.2.0 only in the two privacy notices', () => {
  expect(rest(sepa, SEPA_NOTICES)).toEqual(rest(sepaBefore, SEPA_NOTICES));
});

describe('Zustimmung 1.2.0: who sees the restrictions of the Kanzlei', () => {
  const FIELD = 'einschraenkungenKanzlei';
  const help = (d: FormDefinition) => fieldsById(d).get(FIELD)?.help ?? '';
  const limit = (d: FormDefinition) =>
    d.limits?.find((text) => text.startsWith('Änderungswünsche nimmt er nicht auf')) ?? '';

  it('no longer promises that the client sees them before signing', () => {
    for (const text of [help(zustimmungBefore), limit(zustimmungBefore)]) {
      expect(text).toMatch(/[Dd]er Mandant( sieht sie)? vor dem Unterschreiben/);
    }
    for (const text of [help(zustimmung), limit(zustimmung)]) {
      expect(text).not.toContain('vor dem Unterschreiben');
    }
    expect(help(zustimmung)).toContain('Wer schon unterschrieben hat, hat sie nicht gesehen');
    expect(limit(zustimmung)).toMatch(/nur, wer nach ihr unterschreibt.*Prüfhinweis und sperrt/);
  });

  it('differs from 1.1.0 only in these two texts and the two notices', () => {
    const plain = (d: FormDefinition) => ({
      ...rest(d, ZUSTIMMUNG_NOTICES),
      limits: d.limits?.filter((text) => text !== limit(d)),
      sections: d.sections.map((section) => ({
        ...section,
        fields: section.fields.map((f) => (f.id === FIELD ? { ...f, help: '' } : f)),
      })),
    });
    expect(plain(zustimmung)).toEqual(plain(zustimmungBefore));
    expect(zustimmung.limits?.length).toBe(zustimmungBefore.limits?.length);
  });
});
