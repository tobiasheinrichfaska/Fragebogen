// Preselections are not answers (Tobias 2026-11-14: "wir sollten klar unterscheiden zwischen
// gemachten Angaben und Vorbelegungen"). The draft marks what the app put in — the form's own
// preselection, the master-data link, another role's answer (Part.preset) — so the mark survives
// the interim file; the app replaces only such values, never an answer a person gave, changed or
// cleared. Before, the app guessed: after an interim file an answer equal to the form's
// preselection counted as empty and the link overwrote it (audit 2026-11-14, S5). Fictitious data.
import { join } from 'node:path';
import { buildPackage, decodePackage, packageText } from '../../src/logic/dataPackage';
import { registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import type { MasterData } from '../../src/logic/masterData';
import { decodeQuestionnaire } from '../../src/logic/questionnaireFile';
import { currentPart, latestSealed, presetOf } from '../../src/logic/questionnaire';
import {
  acknowledge,
  answer,
  currentStep,
  editFromSummary,
  enterRole,
  fillMasterData,
  filledFromLink,
  goTo,
  nextChoice,
  nextStep,
  preselected,
  previousStep,
  proposedBy,
  reopen,
  seal,
  sessionFromFile,
  skipToMissing,
  startNewVersion,
  startSession,
  stepsFor,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { note, QUESTIONNAIRE_ID } from '../support/sample';

const form: RegisteredForm = registeredFrom(readJson(join(FORMS_DIR, 'sepa-mandat', '1.1.0.json')));
const AT = { local: '2026-11-05T10:00:00.000+01:00', utc: '2026-11-05T09:00:00.000Z' };

const LINK: MasterData = {
  glaeubigerName: 'Musterkanzlei Beispiel',
  glaeubigerStrasse: 'Beispielweg 1',
  glaeubigerPlzOrt: '12345 Musterstadt',
  glaeubigerLand: 'Deutschland',
  glaeubigerId: 'DE98ZZZ09999999999',
  lastschriftZahlungsart: 'einmalig',
};
const ACCOUNT = {
  kontoVorab: ['nameAnschrift', 'bankverbindung'],
  khAnschriftAusland: false,
  khStrasse: 'Musterstraße 5',
  khPostleitzahl: '12345',
  khOrt: 'Musterstadt',
  khKreditinstitut: 'Beispielbank',
  khIban: 'DE89370400440532013000',
};

const must = (result: SessionResult): Session => {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
};
const value = (s: Session, role: string, id: string) =>
  currentPart(s.questionnaire, role)?.data[id];
const answerAll = (s: Session, values: Readonly<Record<string, unknown>>) =>
  Object.entries(values).reduce((next, [id, raw]) => must(answer(next, id, raw)), s);

function withLink(s: Session, link: MasterData = LINK): Session {
  const filled = fillMasterData(s, link);
  if (!filled.ok) throw new Error('no draft');
  return filled.session;
}

function kanzleiDraft(link?: MasterData): Session {
  const entered = must(enterRole(startSession(form, QUESTIONNAIRE_ID), 'kanzlei'));
  return link === undefined ? entered : withLink(entered, link);
}

/** "Zwischenstand speichern", later opened again and the role entered — the link open again. */
function throughInterimFile(s: Session, role: string, link?: MasterData): Session {
  const decoded = decodePackage(
    JSON.parse(packageText(buildPackage(s.questionnaire, s.form))),
    registryOf([form]),
  );
  if (!decoded.ok) throw new Error(JSON.stringify(decoded.issues));
  const entered = must(enterRole(sessionFromFile(decoded, { ...AT, source: 'file' }), role));
  return link === undefined ? entered : withLink(entered, link);
}

function sealedKanzlei(s: Session, nonce: string): Session {
  return must(seal(s, { nonce: nonce.repeat(16), systemNote: note(AT.local, AT.utc), now: AT }));
}

describe('the link and the interim file', () => {
  it('keeps a payment kind changed by hand, though the link says otherwise', () => {
    const linked = kanzleiDraft(LINK);
    expect(value(linked, 'kanzlei', 'zahlungsart')).toBe('einmalig');
    const changed = must(answer(linked, 'zahlungsart', 'wiederkehrend'));
    expect(filledFromLink(changed, 'zahlungsart')).toBe(false);
    const reopened = throughInterimFile(changed, 'kanzlei', LINK);
    expect(value(reopened, 'kanzlei', 'zahlungsart')).toBe('wiederkehrend');
    expect(filledFromLink(reopened, 'zahlungsart')).toBe(false);
  });

  it('keeps an unchanged link value marked as the link’s, also without the link', () => {
    const reopened = throughInterimFile(kanzleiDraft(LINK), 'kanzlei');
    expect(value(reopened, 'kanzlei', 'glaeubigerName')).toBe('Musterkanzlei Beispiel');
    expect(filledFromLink(reopened, 'glaeubigerName')).toBe(true);
    expect(filledFromLink(reopened, 'zahlungsart')).toBe(true);
  });

  it('lets a newer link replace an unchanged link value, never a changed one', () => {
    const changed = must(answer(kanzleiDraft(LINK), 'glaeubigerStrasse', 'Andere Straße 2'));
    const newer = { ...LINK, glaeubigerName: 'Musterkanzlei Neu', glaeubigerStrasse: 'Neuweg 3' };
    const reopened = throughInterimFile(changed, 'kanzlei', newer);
    expect(value(reopened, 'kanzlei', 'glaeubigerName')).toBe('Musterkanzlei Neu');
    expect(value(reopened, 'kanzlei', 'glaeubigerStrasse')).toBe('Andere Straße 2');
  });

  // Empty is no answer: a link value a person takes out stays out while the questionnaire is open,
  // but an empty field is filled again later — marked as the link's, so it says "bitte prüfen".
  it('leaves a link value emptied by hand empty while open, and fills the empty field later', () => {
    const cleared = must(answer(kanzleiDraft(LINK), 'glaeubigerStrasse', null));
    const again = withLink(must(answer(cleared, 'mandantName', 'Erika M.')));
    expect(value(again, 'kanzlei', 'glaeubigerStrasse')).toBeNull();
    const reopened = throughInterimFile(cleared, 'kanzlei', LINK);
    expect(value(reopened, 'kanzlei', 'glaeubigerStrasse')).toBe('Beispielweg 1');
    expect(filledFromLink(reopened, 'glaeubigerStrasse')).toBe(true);
  });
});

describe('the form’s own preselection', () => {
  it('is marked as such until someone changes it, and the mark survives the interim file', () => {
    const fresh = kanzleiDraft();
    expect(value(fresh, 'kanzlei', 'zahlungsart')).toBe('wiederkehrend');
    expect(preselected(fresh, 'zahlungsart')).toBe(true);
    // The same value again is no change ("Weiter" on an unchanged answer does the same).
    expect(preselected(must(answer(fresh, 'zahlungsart', 'wiederkehrend')), 'zahlungsart')).toBe(
      true,
    );
    expect(preselected(throughInterimFile(fresh, 'kanzlei'), 'zahlungsart')).toBe(true);
    const changed = must(answer(fresh, 'zahlungsart', 'einmalig'));
    expect(preselected(changed, 'zahlungsart')).toBe(false);
    // Changed back, it is an answer that merely equals the preselection: the link leaves it.
    const back = must(answer(changed, 'zahlungsart', 'wiederkehrend'));
    expect(preselected(back, 'zahlungsart')).toBe(false);
    expect(value(throughInterimFile(back, 'kanzlei', LINK), 'kanzlei', 'zahlungsart')).toBe(
      'wiederkehrend',
    );
  });

  it('gives way to the link, whose value is then marked as the link’s', () => {
    const linked = kanzleiDraft(LINK);
    expect(preselected(linked, 'zahlungsart')).toBe(false);
    expect(filledFromLink(linked, 'zahlungsart')).toBe(true);
  });

  it('is never sealed: signing makes every value the signer’s, also in a new version', () => {
    const sealed = sealedKanzlei(answerAll(kanzleiDraft(LINK), { mandantName: 'Erika M.' }), 'a1');
    expect(latestSealed(sealed.questionnaire, 'kanzlei')?.preset).toBeUndefined();
    const next = must(startNewVersion(sealed, 'kanzlei'));
    expect(currentPart(next.questionnaire, 'kanzlei')?.preset).toBeUndefined();
    expect(filledFromLink(withLink(next), 'zahlungsart')).toBe(false);
  });
});

describe('the file format', () => {
  const draft = () => kanzleiDraft(LINK).questionnaire;
  const raw = () => JSON.parse(JSON.stringify(draft())) as Record<string, unknown>;
  const kanzleiPart = (q: Record<string, unknown>) =>
    (q.parts as Record<string, Record<string, unknown>[]>).kanzlei?.[0] ?? {};

  it('reads the marks back exactly', () => {
    const decoded = decodeQuestionnaire(raw());
    expect(decoded.ok && decoded.questionnaire).toEqual(draft());
  });

  it.each<[string, (part: Record<string, unknown>) => void]>([
    ['an unknown source', (p) => Reflect.set(p.preset as object, 'zahlungsart', 'raten')],
    [
      'a mark on a field without a value',
      (p) => Reflect.set(p.preset as object, 'mandantName', 'link'),
    ],
    ['an empty set of marks', (p) => Reflect.set(p, 'preset', {})],
  ])('refuses %s', (_label, spoil) => {
    const q = raw();
    spoil(kanzleiPart(q));
    expect(decodeQuestionnaire(q).ok).toBe(false);
  });

  it('refuses marks on a sealed part', () => {
    const sealed = sealedKanzlei(answerAll(kanzleiDraft(LINK), { mandantName: 'Erika M.' }), 'a1');
    const q = JSON.parse(JSON.stringify(sealed.questionnaire)) as Record<string, unknown>;
    Reflect.set(kanzleiPart(q), 'preset', { zahlungsart: 'link' });
    expect(decodeQuestionnaire(q).ok).toBe(false);
  });
});

describe('a proposal of another role follows it while nobody changes it', () => {
  function kanzleiWith(values: Readonly<Record<string, unknown>>): Session {
    return sealedKanzlei(
      answerAll(kanzleiDraft(LINK), { mandantName: 'Erika M.', ...values }),
      'a1',
    );
  }
  /** The Kanzlei changes its own part again — as a new version or by taking its seal back. */
  function kanzleiAgain(
    s: Session,
    how: 'newVersion' | 'reopen',
    values: Readonly<Record<string, unknown>>,
  ): Session {
    const opened = must(
      how === 'newVersion' ? startNewVersion(s, 'kanzlei') : reopen(s, 'kanzlei'),
    );
    return sealedKanzlei(answerAll(opened, values), 'c3');
  }

  it.each(['newVersion', 'reopen'] as const)(
    'takes the Kanzlei’s newer IBAN into the holder’s draft (%s)',
    (how) => {
      const holder = must(enterRole(kanzleiWith(ACCOUNT), 'kontoinhaber'));
      expect(proposedBy(holder, 'iban')).toBe('Kanzlei (Zahlungsempfänger)');
      const again = kanzleiAgain(holder, how, { khIban: 'DE02120300000000202051' });
      const back = must(enterRole(again, 'kontoinhaber'));
      expect(value(back, 'kontoinhaber', 'iban')).toBe('DE02120300000000202051');
      expect(proposedBy(back, 'iban')).toBe('Kanzlei (Zahlungsempfänger)');
    },
  );

  it.each(['newVersion', 'reopen'] as const)(
    'takes a proposal the Kanzlei no longer makes out again, and says so (%s)',
    (how) => {
      const holder = must(enterRole(kanzleiWith(ACCOUNT), 'kontoinhaber'));
      const again = kanzleiAgain(holder, how, { kontoVorab: ['nameAnschrift'] });
      const back = enterRole(again, 'kontoinhaber');
      if (!back.ok) throw new Error(back.message);
      expect(value(back.session, 'kontoinhaber', 'iban')).toBeUndefined();
      expect(
        presetOf(currentPart(back.session.questionnaire, 'kontoinhaber'), 'iban'),
      ).toBeUndefined();
      expect(back.warnings).toContain(
        'Der Teil „Kanzlei (Zahlungsempfänger)“ gibt „IBAN“ nicht mehr vor; die übernommene Angabe ist entfernt.',
      );
    },
  );

  it('never touches an IBAN the holder changed', () => {
    const holder = must(
      answer(
        must(enterRole(kanzleiWith(ACCOUNT), 'kontoinhaber')),
        'iban',
        'DE75512108001245126199',
      ),
    );
    for (const values of [
      { khIban: 'DE02120300000000202051' },
      { kontoVorab: ['nameAnschrift'] },
    ]) {
      const back = must(enterRole(kanzleiAgain(holder, 'newVersion', values), 'kontoinhaber'));
      expect(value(back, 'kontoinhaber', 'iban')).toBe('DE75512108001245126199');
      expect(proposedBy(back, 'iban')).toBeUndefined();
    }
  });

  it('keeps the holder’s confirmed notices and answers while the proposal changes', () => {
    let holder = must(enterRole(kanzleiWith(ACCOUNT), 'kontoinhaber'));
    holder = acknowledge(must(answer(holder, 'weitereKontoinhaber', false)), 'datenschutz', true);
    const back = must(
      enterRole(
        kanzleiAgain(holder, 'newVersion', { khIban: 'DE02120300000000202051' }),
        'kontoinhaber',
      ),
    );
    expect(value(back, 'kontoinhaber', 'weitereKontoinhaber')).toBe(false);
    expect(currentPart(back.questionnaire, 'kontoinhaber')?.acknowledged).toEqual(['datenschutz']);
  });
});

// Review of 7ed45b2: sealing stores every visible unanswered field as null, so a new version or a
// reopened part held nulls the link took for answers — it filled nothing there any more (before
// the marks it did, and App.continueRole relies on it).
describe('the link in a new version or a reopened part', () => {
  const pfb = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
  const EMPLOYER = {
    agFirma: 'Beispiel Bau GmbH',
    agBetriebsnummer: '12345671',
    agFamilienname: 'Musterfrau',
    agVorname: 'Erika',
    agBeschaeftigungsbeginn: '02.11.2026',
    agArbeitsortBundesland: 'BW',
    agBeschaeftigungsart: 'minijob',
    agTaetigkeit: 'Aushilfe im Verkauf',
    agBefristet: false,
    agArbeitszeitform: 'teilzeit',
    agArbeitszeitmodell: 'monatsstunden',
    agMonatsstunden: '40',
    agArbeitstageProWoche: '2',
    agUrlaubstage: '8',
    agUrlaubBezug: 'individuell',
    agEntgeltArt: 'stundenlohn',
    agStundenlohn: '14,50',
    agErwartetMonat: '520,00',
    agSteuernummer: '21/815/08150',
    agBav: 'keine',
    agSchwerbehinderung: 'nein',
    agBeziehung: 'keine',
    agBesteuerung: 'elstam',
  };
  const FIRM: MasterData = {
    tarifvertrag: 'Manteltarifvertrag Beispielbranche',
    betriebsstaette: 'Filiale Beispielstadt',
  };
  function employerSealedWithoutLink(): Session {
    const entered = must(enterRole(startSession(pfb, QUESTIONNAIRE_ID), 'arbeitgeber'));
    const filled = answerAll(entered, EMPLOYER);
    const sealed = must(
      seal(filled, { nonce: 'd4'.repeat(16), systemNote: note(AT.local, AT.utc), now: AT }),
    );
    expect(latestSealed(sealed.questionnaire, 'arbeitgeber')?.data.agTarif).toBeNull();
    return sealed;
  }

  it.each(['newVersion', 'reopen'] as const)('fills what was signed empty (%s)', (how) => {
    const sealed = employerSealedWithoutLink();
    const opened = must(
      how === 'newVersion' ? startNewVersion(sealed, 'arbeitgeber') : reopen(sealed, 'arbeitgeber'),
    );
    const linked = withLink(opened, FIRM);
    expect(value(linked, 'arbeitgeber', 'agTarif')).toBe('Manteltarifvertrag Beispielbranche');
    expect(value(linked, 'arbeitgeber', 'agBetriebsstaette')).toBe('Filiale Beispielstadt');
    expect(filledFromLink(linked, 'agTarif')).toBe(true);
    // What was signed was shown, and what the link answers is not asked again (2026-12-26).
    expect(linked.unseen?.arbeitgeber).toEqual([]);
    // A value signed earlier stays — it is an answer.
    expect(value(withLink(opened, { firma: 'Andere GmbH' }), 'arbeitgeber', 'agFirma')).toBe(
      'Beispiel Bau GmbH',
    );
  });
});

// Tobias 2026-12-26: „sonst gilt ja der gesetzte Wert als eingegeben statt als Standard und wir[d]
// nicht mehr gefragt“. „Weiter“ shows every preselected question, but „Zur nächsten fehlenden Angabe“
// jumped over the ones nobody had looked at, as if they were answered. Now it passes over answers and
// over preselected questions that stood on the screen, never over one that did not.
describe('„Zur nächsten fehlenden Angabe“ passes over no preselected question nobody has seen', () => {
  const pfb = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.4.0.json')));
  const FIRM: MasterData = {
    firma: 'Beispiel Bau GmbH',
    betriebsnummer: '12345671',
    lohnsteuerMinijob: 'pauschal2',
  };
  const at = (s: Session) => currentStep(s)?.key;
  const skip = (s: Session) => nextChoice(s).skip?.key;
  const employer = (link: MasterData = FIRM) =>
    withLink(must(enterRole(startSession(pfb, QUESTIONNAIRE_ID), 'arbeitgeber')), link);
  /** On with „Weiter“ until that question is on the screen. */
  function upTo(s: Session, fieldId: string): Session {
    let next = s;
    while (at(next) !== `question:${fieldId}`) {
      if (at(next) === 'summary') throw new Error(`${fieldId} was not asked`);
      next = nextStep(next);
    }
    return next;
  }
  /** What „Weiter“ shows from here until it is back at the summary. */
  function followUps(s: Session): (string | undefined)[] {
    const shown: (string | undefined)[] = [];
    for (let next = nextStep(s); at(next) !== 'summary'; next = nextStep(next))
      shown.push(at(next));
    return shown;
  }
  const throughFile = (s: Session): Session => {
    const decoded = decodePackage(
      JSON.parse(packageText(buildPackage(s.questionnaire, s.form))),
      registryOf([pfb]),
    );
    if (!decoded.ok) throw new Error(JSON.stringify(decoded.issues));
    return sessionFromFile(decoded, { ...AT, source: 'file' });
  };

  it('offers no jump where the very next question is preselected and unseen', () => {
    let s = upTo(employer({}), 'agFirma');
    s = must(answer(s, 'agFirma', 'Beispiel Bau GmbH'));
    // The form's own preselection comes next: „Weiter“ alone leads there.
    expect(nextChoice(s)).toMatchObject({ next: { key: 'question:agNummernVorhanden' } });
    expect(skip(s)).toBeUndefined();
  });

  it('begins behind what the link answered, and passes it over', () => {
    const s = employer();
    expect(filledFromLink(s, 'agFirma')).toBe(true);
    expect(at(s)).toBe('question:agNummernVorhanden');
    // The firm's number stands in the link: next is the tax number, open.
    expect(nextChoice(s)).toMatchObject({ next: { key: 'question:agSteuernummer' } });
    expect(at(previousStep(nextStep(s)))).toBe('question:agNummernVorhanden');
  });

  it('stops at the form’s preselection behind an answer', () => {
    let s = upTo(employer({}), 'agFirma');
    s = must(answer(s, 'agFirma', 'Beispiel Bau GmbH'));
    s = must(answer(s, 'agVorname', 'Erika'));
    s = nextStep(upTo(s, 'agSteuernummer'));
    expect(at(s)).toBe('question:agFamilienname');
    expect(nextChoice(s)).toMatchObject({
      next: { key: 'question:agVorname' },
      skip: { key: 'question:agPersonalnummer' },
    });
    s = must(answer(s, 'agPersonalnummer', '17'));
    // agAnlass is preselected („Neueinstellung“) and was never shown.
    expect(skip(s)).toBe('question:agAnlass');
    expect(at(skipToMissing(s))).toBe('question:agAnlass');
  });

  it('does not stop at what the link filled behind an answer', () => {
    let s = employer();
    s = must(answer(s, 'agNummernVorhanden', 'keineSteuernummer'));
    s = must(answer(s, 'agFamilienname', 'Musterfrau'));
    expect(nextChoice(s)).toMatchObject({
      next: { key: 'question:agFamilienname' },
      skip: { key: 'question:agVorname' },
    });
    expect(at(skipToMissing(s))).toBe('question:agVorname');
  });

  it('stops at what another station proposed', () => {
    const kanzlei = answerAll(kanzleiDraft(LINK), { mandantName: 'Erika Musterfrau', ...ACCOUNT });
    const s = must(enterRole(sealedKanzlei(kanzlei, 'a1'), 'kontoinhaber'));
    const asked = stepsFor(s).flatMap((step) => (step.kind === 'question' ? [step.fieldId] : []));
    const proposed = asked.filter((id) => proposedBy(s, id) !== undefined);
    expect(proposed).toContain('mandatKontoinhaberArt');
    // Every question that comes with an answer already stands there: none is jumped over.
    let next = s;
    const shown: (string | undefined)[] = [];
    while (at(next) !== 'summary') {
      shown.push(at(next));
      next = skip(next) === undefined ? nextStep(next) : skipToMissing(next);
    }
    expect(shown).toEqual(expect.arrayContaining(proposed.map((id) => `question:${id}`)));
  });

  it('passes over the ones that stood on the screen', () => {
    let s = upTo(employer(), 'agPersonalnummer');
    for (let i = 0; i < 9; i++) s = previousStep(s);
    expect(at(s)).toBe('question:agNummernVorhanden');
    // Seen: what kind of numbers there are; the firm's number is the link's. Open: the tax number.
    expect(nextChoice(s).next?.key).toBe('question:agSteuernummer');
    s = must(answer(s, 'agSteuernummer', '21/815/08150'));
    s = must(answer(s, 'agFamilienname', 'Musterfrau'));
    s = must(answer(s, 'agVorname', 'Erika'));
    expect(skip(s)).toBe('question:agPersonalnummer');
  });

  it('comes to them after the summary was opened early, too', () => {
    const early = goTo(employer(), 'summary');
    const editing = must(answer(editFromSummary(early, 'agVorname'), 'agVorname', 'Erika'));
    expect(nextChoice(editing)).toMatchObject({ next: { kind: 'summary' }, backToSummary: true });
    // Behind it the personal number is open; before it, only what was never shown.
    let s = must(answer(editing, 'agPersonalnummer', '17'));
    expect(skip(s)).toBe('question:agAnlass');
    s = goTo(nextStep(skipToMissing(s)), 'summary');
    // Shown now: it is passed over from there on.
    s = must(answer(editFromSummary(s, 'agVorname'), 'agVorname', 'Eva'));
    expect(skip(s)).toBe('question:agBeschaeftigungsbeginn');
  });

  it('asks no follow-up the link fills when an answer changed from the summary opens it', () => {
    const s = goTo(employer(), 'summary');
    const changed = must(
      answer(editFromSummary(s, 'agBeschaeftigungsart'), 'agBeschaeftigungsart', 'minijob'),
    );
    expect(filledFromLink(changed, 'agBesteuerung')).toBe(true);
    expect(followUps(changed)).not.toContain('question:agBesteuerung');
    // The one the link says nothing about comes.
    expect(followUps(changed)).toContain('question:agPauschalsteuerAbgewaelzt');
  });

  it('lets the value follow the case, asked only where the link has none for it', () => {
    let s = goTo(employer(FIRM), 'summary');
    s = must(answer(editFromSummary(s, 'agBeschaeftigungsart'), 'agBeschaeftigungsart', 'minijob'));
    expect(value(s, 'arbeitgeber', 'agBesteuerung')).toBe('pauschal2');
    s = must(
      answer(editFromSummary(s, 'agBeschaeftigungsart'), 'agBeschaeftigungsart', 'kurzfristig'),
    );
    expect(value(s, 'arbeitgeber', 'agBesteuerung') ?? null).toBeNull();
    expect(followUps(s)).toContain('question:agBesteuerung');
  });

  it('stops behind the place an interim file goes on at', () => {
    // The file does not say what was seen: it goes on at the preselected questions right before the
    // first open one, and everything preselected behind that place counts as unseen.
    const own = answerAll(employer({}), {
      agFirma: 'Beispiel Bau GmbH',
      agBetriebsnummer: '12345671',
    });
    const left = upTo(own, 'agPersonalnummer');
    let s = must(enterRole(throughFile(left), 'arbeitgeber'));
    expect(at(s)).toBe('question:agSteuernummer');
    s = must(answer(s, 'agSteuernummer', '21/815/08150'));
    s = must(answer(s, 'agFamilienname', 'Musterfrau'));
    s = must(answer(s, 'agVorname', 'Erika'));
    s = must(answer(s, 'agPersonalnummer', '17'));
    expect(skip(s)).toBe('question:agAnlass');
    // What stood before that place counts as seen.
    while (at(s) !== 'question:agFirma') s = previousStep(s);
    expect(skip(s)).toBe('question:agAnlass');
  });
});
