// The Eigenbeleg through the engine (Tobias 2026-11-04): one form for an expense without an
// original receipt, for the Bewirtungsbeleg to an existing restaurant bill and for the cash events
// Privatentnahme, Einlage and Geldtransit. Bewirtung without a bill is selectable with a warning,
// never an exclusion; amounts from 250 € only raise a check hint; the Belegnummer is optional. The
// cases stand in tests/faelle/eigenbeleg/; here is what sealing and passing on make of them, the
// interview and the texts. Fictitious data.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeExclusions } from '../../src/logic/hints';
import { activeInfoBlocks } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import type { Questionnaire } from '../../src/logic/model';
import {
  createQuestionnaire,
  currentPart,
  sealPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { completenessGaps, transmissionBlockers } from '../../src/logic/requirements';
import {
  acknowledge,
  answer,
  enterRole,
  fillMasterData,
  filledFromLink,
  seal as sealSession,
  startSession,
  stepsFor,
  summaryOf,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { decodeCases, type Fall } from '../support/caseFormat';
import { fillIn, knownIn } from '../support/caseRun';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { note, ok, QUESTIONNAIRE_ID, STROKES } from '../support/sample';

const raw = () => readJson(join(FORMS_DIR, 'eigenbeleg', '1.0.0.json'));
const form: RegisteredForm = registeredFrom(raw());
const ROLE = 'aussteller';
const NOTICES = ['aufbewahrung', 'datenschutz', 'keineVorsteuer', 'richtigkeit', 'wannEigenbeleg'];
const AT = { local: '2026-10-16T09:00:00.000+02:00', utc: '2026-10-16T07:00:00.000Z' };

type Values = Record<string, unknown>;

const BASE: Values = {
  firma: 'Beispiel Malerbetrieb',
  mandantennummer: '99999',
  ausstellerName: 'Erika Musterfrau',
};
const END: Values = { belegnummer: 'EB-2026-001', ausstellungsdatum: '16.10.2026' };

/** Parking fee paid from the till, the ticket kept at the barrier. */
const PARKEN: Values = {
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
  zahlungsart: 'bar',
  kassenbuch: true,
};

const TRANSIT: Values = {
  vorgangsart: 'geldtransit',
  vorgangsdatum: '15.10.2026',
  geldtransitRichtung: 'kasseZuBank',
  transitPerson: 'Max Mustermann',
  geldBetrag: '1.250,00',
  transitGrund: 'Tageseinnahmen zur Bank gebracht',
  kassenbuchGeld: true,
  bankbeleg: true,
};

function draftWith(...parts: Values[]): Questionnaire {
  return Object.entries(Object.assign({}, BASE, ...parts) as Values).reduce(
    (q, [id, value]) => ok(setValue(q, form, ROLE, id, value)),
    ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, ROLE)),
  );
}

const notices = (q: Questionnaire) =>
  activeInfoBlocks(form.definition, ROLE, currentPart(q, ROLE)?.data ?? {}).map((b) => b.id);
const seal = (q: Questionnaire, typed = false) =>
  sealPart(q, form, ROLE, {
    nonce: 'e1'.repeat(16),
    systemNote: note(AT.local, AT.utc),
    acknowledged: notices(q),
    signature: typed
      ? { method: 'typed', name: 'Erika Musterfrau' }
      : { method: 'drawn', strokes: STROKES },
  });
const excluded = (q: Questionnaire) => activeExclusions(q, form.definition).map((e) => e.id);

const CASES_DIR = fileURLToPath(new URL('../faelle/eigenbeleg/', import.meta.url));
const CASES = new Map<string, Fall>(
  readdirSync(CASES_DIR)
    .flatMap((file) => decodeCases(readJson(join(CASES_DIR, file))).faelle)
    .map((fall) => [fall.id, fall]),
);
/** The answers of a case of the collection as the app would hold them. */
function caseOf(id: string): Questionnaire {
  const fall = CASES.get(id);
  if (!fall) throw new Error(`no case ${id}`);
  return fillIn(fall, form, knownIn([form])).questionnaire;
}

describe('sealing and passing on the cases of the collection', () => {
  it.each([
    ['EB-AG-01', 'an expense from the till'],
    ['EB-AG-04', 'an expense paid privately'],
    ['EB-AG-08', 'no Zweitschrift asked for'],
    ['EB-AG-10', 'another reason, explained'],
    ['EB-GB-01', 'a Privatentnahme'],
    ['EB-GB-03', 'an Einlage'],
    ['EB-GB-04', 'a Geldtransit to the bank'],
    ['EB-GB-05', 'a Geldtransit between two tills'],
    ['EB-GB-07', 'a Privatentnahme from the account'],
    ['EB-GB-12', 'a Privatentnahme from a GmbH, confirmed'],
    ['EB-BW-03', 'a Bewirtung without the bill, confirmed'],
    ['EB-BW-06', 'a Bewirtungsbeleg without a tip'],
    ['EB-BW-07', 'a Bewirtungsbeleg without the number of the bill'],
    ['EB-BW-09', 'a Bewirtungsbeleg without number and tip'],
    ['EB-BT-01', '249,99 €'],
    ['EB-BT-02', '250,00 €'],
    ['EB-BT-03', '1.000,00 €'],
    ['EB-BT-07', 'a gift over 50 €'],
    ['EB-BT-10', 'a foreign currency with its rate'],
    ['EB-BT-11', 'no Belegnummer'],
    ['EB-BT-14', 'the first valid day'],
  ])('%s seals and may be passed on: %s', (id) => {
    for (const typed of [false, true]) {
      const signed = ok(seal(caseOf(id), typed));
      expect(transmissionBlockers(signed, form)).toEqual([]);
      expect(completenessGaps(signed, form)).toEqual([]);
    }
  });

  it.each([
    ['EB-AG-09', 'grundErlaeuterung'],
    ['EB-GB-11', 'hinweisKapitalgesellschaft'],
    ['EB-BW-02', 'bewirtungHinweis'],
    ['EB-BT-08', 'geschenkEmpfaenger'],
  ])('%s does not seal without %s', (id, missing) => {
    expect(seal(caseOf(id))).toMatchObject({
      ok: false,
      code: 'missingRequired',
      detail: [missing],
    });
  });

  it.each(['EB-AS-01', 'EB-AS-02', 'EB-AS-03', 'EB-AS-04', 'EB-AS-05'])(
    '%s is excluded: neither sealed nor passed on',
    (id) => {
      const q = caseOf(id);
      expect(seal(q)).toMatchObject({ ok: false, code: 'outOfScope' });
      expect(transmissionBlockers(q, form).map((b) => b.code)).toContain('outOfScope');
    },
  );
});

describe('a GmbH has no Privatentnahme', () => {
  it('takes the Rechtsform from the bookmark link once the question appears', () => {
    const entered = must(enterRole(startSession(form, QUESTIONNAIRE_ID), ROLE));
    const filled = fillMasterData(entered, {
      firma: 'Beispiel GmbH',
      rechtsform: 'kapitalgesellschaft',
    });
    if (!filled.ok) throw new Error('no draft');
    let s = filled.session;
    expect(value(s, 'rechtsform')).toBeUndefined();
    s = must(answer(s, 'vorgangsart', 'privatentnahme'));
    expect(value(s, 'rechtsform')).toBe('kapitalgesellschaft');
    expect(filledFromLink(s, 'rechtsform')).toBe(true);
    expect(questions(s)).toContain('hinweisKapitalgesellschaft');
  });
});

describe('exclusions', () => {
  it('lifts an exclusion when the kind changes to a cash event', () => {
    const q = draftWith(PARKEN, { artAusgabe: 'lohn' });
    expect(excluded(q)).toEqual(['lohn']);
    const switched = ok(setValue(q, form, ROLE, 'vorgangsart', 'einlage'));
    expect(excluded(switched)).toEqual([]);
  });
});

// Tobias 2026-11-04: Bewirtung stays selectable against the research recommendation, with a clear
// warning to the issuer and a hint for the Kanzlei.
describe('Bewirtung is selectable with a warning', () => {
  it('asks for the confirmation right after the kind of expense', () => {
    const ids = form.definition.sections.flatMap((section) => section.fields).map((f) => f.id);
    expect(ids.indexOf('bewirtungHinweis')).toBeGreaterThan(ids.indexOf('artAusgabe'));
    expect(ids.indexOf('bewirtungHinweis')).toBeLessThan(ids.indexOf('grundOhneOriginal'));
  });

  it('states the warning in plain words: Gaststätte receipt, Zweitschrift, own home', () => {
    const field = form.definition.sections
      .flatMap((s) => s.fields)
      .find((f) => f.id === 'bewirtungHinweis');
    const text = `${field?.question ?? ''} ${field?.help ?? ''}`;
    for (const part of [
      '§ 4 Abs. 5 Satz 1 Nr. 2 EStG',
      'Zweitschrift',
      'eigenen Wohnung',
      'nicht abziehbar',
    ]) {
      expect(text).toContain(part);
    }
  });
});

// Tobias 2026-11-15 (EB-5): „ja“ — a Bewirtungsbeleg to a restaurant bill the issuer has. In a
// Gaststätte the law asks only for the occasion and the participants next to its bill
// (§ 4 Abs. 5 Satz 1 Nr. 2 Satz 3 EStG); the Vorsteuer comes from that bill.
describe('Bewirtungsbeleg to an existing restaurant bill', () => {
  it('says the bill belongs to it, and not that there is no Vorsteuer', () => {
    const beleg = notices(caseOf('EB-BW-05'));
    expect(beleg).toContain('bewirtungsbelegRechnung');
    expect(beleg).not.toContain('keineVorsteuer');
    expect(notices(caseOf('EB-AG-01')).sort()).toEqual(NOTICES);
  });

  // BMF-Schreiben vom 19.11.2025 Rn. 13, 20, 22 (checked 2026-11-15): a TSE-secured bill, kept
  // together with this record and pointing to it.
  it('names the TSE and ties the record to the bill by its number', () => {
    const block = form.definition.infoBlocks.find((b) => b.id === 'bewirtungsbelegRechnung');
    expect(block?.text).toContain('Sicherheitseinrichtung (TSE)');
    // Audit 2026-11-15: Rn. 13 asks for the TSE only where the restaurant uses an electronic till;
    // a bill settled later without cash, a failed TSE and a restaurant abroad are other cases.
    const conditional = 'Nutzt die Gaststätte eine elektronische Kasse';
    expect(block?.text).toContain(conditional);
    expect(block?.text).toContain('Zahlungsbeleg');
    expect(block?.text).toContain('im Ausland');
    const fields = form.definition.sections.flatMap((s) => s.fields);
    expect(fields.find((f) => f.id === 'bewirtungHinweis')?.help).toContain(conditional);
    // Audit 2026-11-16: machine-made always (R 4.10 Abs. 8 EStR), the TSE only with such a till.
    const help = fields.find((f) => f.id === 'bewirtungHinweis')?.help ?? '';
    expect(help).toContain('maschinell erstellt und registriert');
    expect(help).toContain('R 4.10 Abs. 8 EStR');
    expect(help).not.toContain('genügt dann nicht');
    expect(block?.text).toContain('Sie muss maschinell erstellt und registriert sein');
    // Audit 2026-11-16, round 3: the Kanzlei's hint says the same, and the question speaks of a
    // restaurant only (a meal in the firm needs no restaurant bill).
    const kanzlei = form.definition.checkHints?.find((h) => h.id === 'bewirtungsbeleg');
    expect(kanzlei?.message).toContain(
      'maschinell erstellt und registriert, bei einer elektronischen Kasse',
    );
    expect(kanzlei?.source).toContain('R 4.10 Abs. 8 EStR');
    expect(help).toContain('Gaststätten im Ausland');
    // Audit 2026-11-16, round 4: the same exceptions as the notice and the Kanzlei's hint.
    expect(help).toContain('Ausfall der TSE');
    expect(help).toContain('unbaren Abrechnung');
    // On a TSE failure the bill still comes from the till, only without the safeguard.
    expect(help).toContain('Bei einem Ausfall der TSE genügt die Rechnung aus der Kasse');
    // Round 5: the exceptions follow the TSE, not the handwritten receipt.
    expect(help.indexOf('Ausfall der TSE')).toBeGreaterThan(help.indexOf('(TSE) abgesichert'));
    expect(fields.find((f) => f.id === 'bewirtungHinweis')?.question).toContain(
      'Bewirtung in einer Gaststätte',
    );
    // Loop 6: the Kanzlei's hint for a missing bill and the condition's reason say the same as the
    // notice (registriert, the exceptions to the TSE).
    const gaststaette = form.definition.checkHints?.find((h) => h.id === 'bewirtungGaststaette');
    expect(gaststaette?.message).toContain('maschinell erstellt und registriert');
    expect(gaststaette?.message).toContain('anders bei einem Ausfall der TSE');
    expect(fields.find((f) => f.id === 'bewirtungHinweis')?.because).toContain(
      'maschinell erstellte und registrierte Rechnung',
    );
    for (const id of ['bewirtungGaststaette', 'bewirtungsbeleg']) {
      expect(form.definition.checkHints?.find((h) => h.id === id)?.message, id).toMatch(
        /elektronischen? Kasse/,
      );
    }
  });
});

describe('voucher data', () => {
  it('refuses a transaction before 01.01.2025 at sealing and warns at once', () => {
    const early = draftWith(PARKEN, { vorgangsdatum: '31.12.2024' }, END);
    expect(seal(early)).toMatchObject({ ok: false, code: 'outsideValidity' });
    expect(setValue(early, form, ROLE, 'vorgangsdatum', '31.12.2024')).toMatchObject({
      ok: true,
      warnings: ['validity.outside'],
    });
  });
});

function must(result: SessionResult): Session {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(' ')}`);
  return result.session;
}

const value = (s: Session, id: string) => currentPart(s.questionnaire, ROLE)?.data[id];
const questions = (s: Session) =>
  stepsFor(s).flatMap((step) => (step.kind === 'question' ? [step.fieldId] : []));

describe('the interview as the issuer sees it', () => {
  it('shows an exclusion in the summary and refuses to sign', () => {
    let s = must(enterRole(startSession(form, QUESTIONNAIRE_ID), ROLE));
    for (const [id, raw] of Object.entries({ ...BASE, ...PARKEN, artAusgabe: 'spende' })) {
      s = must(answer(s, id, raw));
    }
    const summary = summaryOf(s);
    expect(summary?.readyToSign).toBe(false);
    expect(summary?.outOfScope?.[0]).toContain('Zuwendungsbestätigung');
  });

  it('signs a Geldtransit after the four notices', () => {
    let s = must(enterRole(startSession(form, QUESTIONNAIRE_ID), ROLE));
    for (const [id, raw] of Object.entries({ ...BASE, ...TRANSIT, ...END })) {
      s = must(answer(s, id, raw));
    }
    for (const id of NOTICES) s = acknowledge(s, id, true);
    expect(summaryOf(s)?.missingRequired).toEqual([]);
    const signed = must(
      sealSession(s, {
        nonce: 'e2'.repeat(16),
        systemNote: note(AT.local, AT.utc),
        signature: { method: 'typed', name: 'Erika Musterfrau' },
        now: AT,
      }),
    );
    expect(transmissionBlockers(signed.questionnaire, form)).toEqual([]);
    expect(currentPart(signed.questionnaire, ROLE)?.data.geldBetrag).toBe('1250.00');
  });
});
