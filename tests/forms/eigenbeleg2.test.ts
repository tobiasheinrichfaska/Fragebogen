// Eigenbeleg draft 0.1.0, review findings 1, 2, 4, 5, 6, 7 and 10 (2026-12-02). Fictitious data.
import { join } from 'node:path';
import { checkHints } from '../../src/logic/hints';
import { activeInfoBlocks, visibleFields } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import type { Questionnaire } from '../../src/logic/model';
import {
  createQuestionnaire,
  currentPart,
  sealPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { DRAFTS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { note, ok, QUESTIONNAIRE_ID } from '../support/sample';

const form: RegisteredForm = registeredFrom(readJson(join(DRAFTS_DIR, 'eigenbeleg', '0.1.0.json')));
const ROLE = 'aussteller';
type Values = Record<string, unknown>;
const field = (id: string) => {
  const found = form.definition.sections.flatMap((s) => s.fields).find((f) => f.id === id);
  if (!found) throw new Error(`no field ${id}`);
  return found;
};

const BASE: Values = {
  firma: 'Beispiel Malerbetrieb',
  mandantennummer: '99999',
  ausstellerName: 'Erika Musterfrau',
};
function draftWith(...parts: Values[]): Questionnaire {
  return Object.entries(Object.assign({}, BASE, ...parts) as Values).reduce(
    (q, [id, value]) => ok(setValue(q, form, ROLE, id, value)),
    ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, ROLE)),
  );
}
const asked = (q: Questionnaire) =>
  visibleFields(form.definition, ROLE, currentPart(q, ROLE)?.data ?? {}).map((f) => f.id);
const hintIds = (q: Questionnaire) => checkHints(q, form.definition).map((h) => h.id);

const BELEG: Values = {
  vorgangsart: 'bewirtungsbeleg',
  vorgangsdatum: '15.10.2026',
  bbGaststaette: 'Gasthaus Beispiel, Musterstadt',
  bbAnlass: 'Besprechung des Auftrags Neubau Musterstraße mit der Beispiel GmbH',
  bbTeilnehmer: 'Erika Musterfrau\nMax Mustermann, Beispiel GmbH',
  bbRechnungsbetrag: '86,40',
  bbBezahlt: 'betrieb',
  belegnummer: 'EB-2026-001',
  ausstellungsdatum: '16.10.2026',
};
const AUSGABE: Values = {
  vorgangsart: 'ausgabe',
  vorgangsdatum: '15.10.2026',
  artAusgabe: 'parken',
  grundOhneOriginal: 'einbehalten',
  zahlungsempfaenger: 'Parkhaus Beispielplatz',
  ortDerAusgabe: 'Musterstadt, Beispielplatz 1',
  leistung: '2 Stunden Parken',
  betrieblicherAnlass: 'Kundentermin bei der Beispiel GmbH',
  inEuro: true,
  betrag: '4,50',
};

describe('Eigenbeleg review 2026-12-02', () => {
  it('1: the number of the restaurant bill is voluntary and says what to write instead', () => {
    const f = field('bbRechnungsnummer');
    expect(f.required).toBe(false);
    expect(f.help).toContain('keine Nummer steht, lassen Sie das Feld leer');
    const q = draftWith(BELEG);
    expect(asked(q)).toContain('bbRechnungsnummer');
    expect(
      sealPart(q, form, ROLE, {
        nonce: 'e5'.repeat(16),
        systemNote: note('2026-10-16T09:00:00.000+02:00', '2026-10-16T07:00:00.000Z'),
        acknowledged: activeInfoBlocks(form.definition, ROLE, currentPart(q, ROLE)?.data ?? {}).map(
          (block) => block.id,
        ),
        signature: { method: 'typed', name: 'Erika Musterfrau' },
      }),
      'no dead end on the missing number',
    ).toMatchObject({ ok: true });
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
    expect(hintIds(draftWith(AUSGABE, { zahlungsart: 'bezahldienstBetrieb' }))).toContain(
      'unbarZuordnen',
    );
    expect(hintIds(draftWith(AUSGABE, { zahlungsart: 'bezahldienstBetrieb' }))).not.toContain(
      'privatBezahlt',
    );
    expect(hintIds(draftWith(AUSGABE, { zahlungsart: 'bezahldienstPrivat' }))).toContain(
      'privatBezahlt',
    );
    expect(hintIds(draftWith(AUSGABE, { zahlungsart: 'bezahldienstPrivat' }))).not.toContain(
      'unbarZuordnen',
    );
    for (const id of ['bezahldienstBetrieb', 'bezahldienstPrivat']) {
      expect(asked(draftWith(AUSGABE, { zahlungsart: id }))).toContain('zahlungsnachweis');
    }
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

  it('7: an amount of 0,00 is flagged, a foreign amount has a lower bound', () => {
    expect(field('betragFremdwaehrung').min).toBe(0.01);
    expect(hintIds(draftWith(AUSGABE, { betrag: '0,00' }))).toContain('betragNull');
    expect(hintIds(draftWith(BELEG, { bbRechnungsbetrag: '0' }))).toContain('betragNull');
    expect(
      hintIds(
        draftWith({
          vorgangsart: 'einlage',
          rechtsform: 'personengesellschaft',
          geldBetrag: '0,00',
        }),
      ),
    ).toContain('betragNull');
    expect(hintIds(draftWith(AUSGABE))).not.toContain('betragNull');
  });

  it('10: the Anlass of a Bewirtung says what is too general', () => {
    expect(field('bewirtungAnlass').help).toContain(
      'Allgemeine Worte wie „Arbeitsessen“ oder „Kundenpflege“ genügen nicht.',
    );
  });
});

// Audit 2026-12-24: the limits of § 6 Abs. 2 EStG are tested without the VAT in the price, whether or
// not it is deductible (R 9b Abs. 2 S. 1, 2 EStR); only a gift is tested gross.
it('names the net price for the limit of geringwertige Wirtschaftsgüter', () => {
  const hint = checkHints(
    draftWith(AUSGABE, { artAusgabe: 'anschaffung', betrag: '900,00' }),
    form.definition,
  ).find((h) => h.id === 'anschaffung');
  expect(hint?.message).toContain('ohne die im Preis enthaltene Umsatzsteuer');
  expect(hint?.message).not.toContain('brutto');
  expect(hint?.source).toContain('R 9b Abs. 2 Satz 1, 2 EStR');
});
