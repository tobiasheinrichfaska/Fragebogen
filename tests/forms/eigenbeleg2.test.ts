// Eigenbeleg 1.0.0 (its draft 0.1.0), review findings 1, 2, 4, 5, 6, 7 and 10 (2026-12-02): the
// texts and the definition. The cases stand in tests/faelle/eigenbeleg/.
import { join } from 'node:path';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';

const form: RegisteredForm = registeredFrom(readJson(join(FORMS_DIR, 'eigenbeleg', '1.0.0.json')));
const ROLE = 'aussteller';
const field = (id: string) => {
  const found = form.definition.sections.flatMap((s) => s.fields).find((f) => f.id === id);
  if (!found) throw new Error(`no field ${id}`);
  return found;
};

describe('Eigenbeleg review 2026-12-02', () => {
  it('1: the number of the restaurant bill is voluntary and says what to write instead', () => {
    const f = field('bbRechnungsnummer');
    expect(f.required).toBe(false);
    expect(f.help).toContain('keine Nummer steht, lassen Sie das Feld leer');
  });

  it('2: the amount of the bill says how a foreign currency is entered', () => {
    expect(field('bbRechnungsbetrag').help).toContain(
      'in Euro; bei fremder Währung der Betrag laut Kontoauszug oder Tageskurs',
    );
    expect(field('bbTrinkgeld').help).toContain('in Euro');
  });

  it('4: a payment service is split into the firm’s and the private one', () => {
    const options = (field('zahlungsart').options ?? []).map((o) => o.id);
    expect(options).not.toContain('bezahldienst');
    expect(options).toContain('bezahldienstBetrieb');
    expect(options).toContain('bezahldienstPrivat');
  });

  it('5: the help of a Bewirtung as expense points to the Bewirtungsbeleg', () => {
    const hint = 'Haben Sie die Rechnung der Gaststätte, wählen Sie oben ‚Bewirtungsbeleg‘.';
    expect(field('bewirtungOrt').help).toContain(hint);
    expect(field('bewirtungHinweis').help).toContain(hint);
  });

  it('6: the confirmation names only an expense without an original voucher', () => {
    const text = form.definition.roles.find((r) => r.id === ROLE)?.confirmationText ?? '';
    expect(text).toContain(
      'Bei einer Ausgabe ohne Originalbeleg versichere ich, dass mir kein verwendbarer Originalbeleg vorliegt und ich die Ausgabe nicht ein zweites Mal einreiche.',
    );
    expect(text.startsWith('Ich versichere, dass der Vorgang so stattgefunden hat')).toBe(true);
  });

  it('7: a foreign amount has a lower bound', () => {
    expect(field('betragFremdwaehrung').min).toBe(0.01);
  });

  it('10: the Anlass of a Bewirtung says what is too general', () => {
    expect(field('bewirtungAnlass').help).toContain(
      'Allgemeine Worte wie „Arbeitsessen“ oder „Kundenpflege“ genügen nicht.',
    );
  });
});

// Audit 2026-12-24: the limits of § 6 Abs. 2 EStG are tested without the VAT in the price, whether or
// not it is deductible.
it('names the source of the net price for geringwertige Wirtschaftsgüter', () => {
  const hint = form.definition.checkHints?.find((h) => h.id === 'anschaffung');
  expect(hint?.source).toContain('R 9b Abs. 2 Satz 1, 2 EStR');
});
