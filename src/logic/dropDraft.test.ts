// "Entwurf verwerfen" in the overview (Tobias 2026-12-24): a new version begun by mistake blocked the
// PDF and could not be taken back. The device session goes back to how it stood before that draft —
// with what it keeps about the draft besides the questionnaire. All data invented.
import {
  completeSofortmeldung,
  employerOnly,
  sofortmeldung as form,
} from '../../tests/support/sofortmeldungSession';
import {
  guardianForm,
  minorWithGuardian,
  NONCE_PERSON_V2,
  note,
  QUESTIONNAIRE_ID,
  STROKES,
} from '../../tests/support/sample';
import { registryOf } from './formRegistry';
import { EMPTY_INBOX, addToInbox, mergeInbox, withKanzleiReceipts } from './kanzlei';
import { mergeHashOf } from './mergeRecord';
import type { Questionnaire } from './model';
import { currentPart, latestSealed } from './questionnaire';
import { resumeAction } from './resume';
import { transmissionBlockers } from './requirements';
import {
  acknowledge,
  answer,
  dropDraft,
  dropDraftQuestion,
  enterRole,
  fillMasterData,
  filledFromLink,
  leaveRole,
  markSaved,
  reopen,
  roleStates,
  seal,
  sessionFromFile,
  startNewVersion,
  startSession,
  takeOver,
  type Session,
  type SessionResult,
} from './session';
import { verifyQuestionnaire } from './verify';

const registry = registryOf([form]);
const AT = { local: '2026-10-31T09:00:00.000+01:00', utc: '2026-10-31T08:00:00.000Z' };
const FILE = { ...AT, source: 'file' as const, fileSha256: 'c'.repeat(64) };
const NOTICES = ['datenschutz', 'mitfuehrungspflicht'];

const must = (result: SessionResult): Session => {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
};
const drop = (session: Session, role: string) => must(dropDraft(session, role));
const opened = (questionnaire: Questionnaire) =>
  sessionFromFile({ questionnaire, form, origin: 'published' }, FILE);
const stateOf = (session: Session, role: string) =>
  roleStates(session).find((state) => state.role.id === role);
const signAgain = (session: Session) =>
  must(
    seal(session, {
      nonce: NONCE_PERSON_V2,
      systemNote: note(AT.local, AT.utc, ['touch']),
      signature: { method: 'drawn', strokes: STROKES },
      now: AT,
    }),
  );

describe('a new version begun by mistake', () => {
  it('goes away: the sealed version is current again and nothing blocks the PDF', () => {
    const complete = completeSofortmeldung();
    let s = must(startNewVersion(complete, 'person'));
    s = must(answer(s, 'vorname', 'Falsch'));
    expect(transmissionBlockers(s.questionnaire, form).map((b) => b.code)).toEqual(['draftOpen']);

    const back = drop(s, 'person');
    expect(back.questionnaire).toEqual(complete.questionnaire);
    expect(transmissionBlockers(back.questionnaire, form)).toEqual([]);
    expect(stateOf(back, 'person')).toMatchObject({ state: 'signed', version: 1, canReopen: true });
    expect(verifyQuestionnaire(back.questionnaire, { registry })).toEqual(
      verifyQuestionnaire(complete.questionnaire, { registry }),
    );
    expect(back.role).toBeUndefined();
    expect(back.stepKey).toBeUndefined();
    expect(back.arrivals).toEqual(complete.arrivals);
  });

  it('leaves a merged questionnaire valid, its receipts and merge hash included', () => {
    const inbox = [employerOnly(), completeSofortmeldung()].reduce(
      (all, session, i) =>
        addToInbox(all, {
          name: `${i}.pdf`,
          fileSha256: String(i).padStart(64, '0'),
          questionnaire: session.questionnaire,
          form,
          origin: 'published',
          received: { ...AT, timeZone: 'Europe/Berlin' },
        }).inbox,
      EMPTY_INBOX,
    );
    const [group] = mergeInbox(inbox, registry).groups;
    const merged = group && withKanzleiReceipts(group, inbox, '0.1.0')?.questionnaire;
    if (!merged) throw new Error('nothing merged');
    expect(merged.receipts.length).toBeGreaterThan(0);
    const back = drop(must(startNewVersion(opened(merged), 'arbeitgeber')), 'arbeitgeber');
    expect(back.questionnaire).toEqual(merged);
    expect(back.questionnaire.mergeHash).toBe(mergeHashOf(back.questionnaire));
    expect(verifyQuestionnaire(back.questionnaire, { registry })).toEqual(
      verifyQuestionnaire(merged, { registry }),
    );
  });

  it('keeps the guardian bound to the version it confirmed', () => {
    const questionnaire = minorWithGuardian();
    const s = sessionFromFile({ questionnaire, form: guardianForm(), origin: 'published' }, FILE);
    const back = drop(must(startNewVersion(s, 'person')), 'person');
    expect(back.questionnaire).toEqual(questionnaire);
    expect(transmissionBlockers(back.questionnaire, guardianForm())).toEqual([]);
  });

  it('asks for nothing to be saved only where everything was saved before', () => {
    const complete = completeSofortmeldung();
    const memory = (session: Session) => resumeAction({ allowed: true, offerOpen: false, session });
    const saved = markSaved(complete);
    const draft = must(startNewVersion(saved, 'person'));
    expect(memory(draft)).toBe('save');
    expect(drop(draft, 'person').dirty).toBe(false);
    expect(memory(drop(draft, 'person'))).toBe('clear');
    // Never saved before, or something else changed meanwhile: still to be saved.
    expect(drop(must(startNewVersion(complete, 'person')), 'person').dirty).toBe(true);
    const both = must(startNewVersion(draft, 'arbeitgeber'));
    const one = drop(both, 'person');
    expect(one.dirty).toBe(true);
    expect(stateOf(one, 'arbeitgeber')?.state).toBe('draft');
    // The saved file holds the draft: without it the questionnaire differs from that file.
    expect(drop(opened(draft.questionnaire), 'person').dirty).toBe(true);
  });

  // Audit 2026-12-25: the link leaves the address bar once a part is begun; the browser's copy went
  // with the draft, and a reload showed an empty start page.
  it('keeps a questionnaire that only a link brought, until a file holds it', () => {
    const byLink: Session = { ...opened(employerOnly().questionnaire), onlyInLink: true };
    const begun = must(enterRole(byLink, 'person'));
    const back = drop(begun, 'person');
    expect(back.questionnaire).toEqual(byLink.questionnaire);
    expect(resumeAction({ allowed: true, offerOpen: false, session: back })).toBe('save');
    // The next part begun and discarded as well.
    expect(drop(must(enterRole(back, 'person')), 'person').dirty).toBe(true);
    expect(drop(must(enterRole(markSaved(byLink), 'person')), 'person').dirty).toBe(false);
  });

  it('goes back to the notices as they were confirmed before', () => {
    const here = must(startNewVersion(completeSofortmeldung(), 'person'));
    const withdrawn = acknowledge(here, 'datenschutz', false);
    expect(drop(withdrawn, 'person').acknowledged.person).toEqual(NOTICES);
    // Read from a file, the signed part brought no confirmations into this session.
    const file = opened(completeSofortmeldung().questionnaire);
    const confirmed = acknowledge(must(startNewVersion(file, 'person')), 'datenschutz', true);
    const again = must(startNewVersion(drop(confirmed, 'person'), 'person'));
    expect(again.acknowledged.person).toBeUndefined();
    expect(currentPart(again.questionnaire, 'person')?.acknowledged).toBeUndefined();
  });

  it('asks naming the version that stays', () => {
    const s = must(startNewVersion(completeSofortmeldung(), 'person'));
    expect(dropDraftQuestion(s, 'person')).toBe(
      'Entwurf „Beschäftigte Person“ verwerfen?\n\nAlle Angaben dieser neuen Fassung gehen verloren. Die abgeschlossene Fassung 1 bleibt unverändert und gilt weiter. Das lässt sich nicht rückgängig machen. Bereits gespeicherte Dateien bleiben erhalten.',
    );
  });
});

describe('the first draft of a role', () => {
  it('goes away: the role is open again and starts afresh, the other part stays', () => {
    const employer = markSaved(employerOnly());
    let s = must(answer(must(enterRole(employer, 'person')), 'vorname', 'Jürgen'));
    s = acknowledge(s, 'datenschutz', true);
    expect(transmissionBlockers(s.questionnaire, form)).not.toEqual([]);
    expect(dropDraftQuestion(s, 'person')).toContain(
      '\n\nAlle Angaben dieses Teils gehen verloren. Der Teil ist danach wieder leer. ',
    );

    const back = drop(leaveRole(s), 'person');
    expect(back.questionnaire).toEqual(employer.questionnaire);
    expect(back.dirty).toBe(false);
    expect(transmissionBlockers(back.questionnaire, form)).toEqual([]);
    expect(stateOf(back, 'person')?.state).toBe('missing');
    const again = must(enterRole(back, 'person'));
    expect(currentPart(again.questionnaire, 'person')?.data.vorname).toBeUndefined();
    expect(again.acknowledged.person).toBeUndefined();
  });

  it('lets the master-data link fill the part again, also what was taken out by hand', () => {
    const link = { firma: 'Beispiel Bau GmbH' };
    const linked = (session: Session) => {
      const filled = fillMasterData(session, link);
      if (!filled.ok) throw new Error('no draft');
      return filled.session;
    };
    const entered = linked(must(enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber')));
    const cleared = must(answer(entered, 'agFirma', ''));
    expect(cleared.masterData?.fills.arbeitgeber?.agFirma?.state).toBe('released');
    const back = drop(cleared, 'arbeitgeber');
    expect(back.masterData).toEqual({ record: link, fills: {} });
    const again = linked(must(enterRole(back, 'arbeitgeber')));
    expect(currentPart(again.questionnaire, 'arbeitgeber')?.data.agFirma).toBe(link.firma);
    expect(filledFromLink(again, 'agFirma')).toBe(true);
  });

  it('may have been begun by answers taken over from another file', () => {
    const source = completeSofortmeldung().questionnaire;
    const empty = startSession(form, '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d');
    const taken = takeOver(empty, { questionnaire: source, form, altered: false });
    if (!taken.ok) throw new Error(taken.message);
    // Another case: its notices are asked anew (audit 2026-12-26); dropping takes back given ones.
    expect(taken.session.acknowledged.person).toBeUndefined();
    expect(dropDraftQuestion(taken.session, 'person')).not.toContain('schon einmal');
    const one = drop(taken.session, 'person');
    expect(one.acknowledged.person).toBeUndefined();
    expect(one.dirty).toBe(true);
    const none = drop(one, 'arbeitgeber');
    expect(none.questionnaire.parts).toEqual({});
    expect(none.dirty).toBe(false);
  });

  it('that came with a file or link says that it may have been completed once', () => {
    const s = opened(must(enterRole(employerOnly(), 'person')).questionnaire);
    expect(dropDraftQuestion(s, 'person')).toContain(
      'Alle Angaben dieses Teils gehen verloren, auch wenn er schon einmal abgeschlossen war. Der Teil ist danach wieder leer.',
    );
    const back = drop(s, 'person');
    expect(back.questionnaire).toEqual(employerOnly().questionnaire);
    expect(back.dirty).toBe(true);
    expect(back.acknowledged).toEqual({});
  });
});

describe('a draft from "Unterschrift zurücknehmen"', () => {
  it('is lost for good without an earlier version, and the question says so', () => {
    const s = must(reopen(completeSofortmeldung(), 'person'));
    expect(dropDraftQuestion(s, 'person')).toContain(
      '\n\nAchtung: Dieser Teil war schon abgeschlossen. Alle Angaben darin gehen verloren, auch die damals abgeschlossenen. Der Teil ist danach wieder leer. ',
    );
    const back = drop(s, 'person');
    expect(back.questionnaire).toEqual(employerOnly().questionnaire);
    expect(stateOf(back, 'person')?.state).toBe('missing');
    expect(back.acknowledged.person).toBeUndefined();
  });

  it('goes back to the version before, which can be reopened and discarded in turn', () => {
    const complete = completeSofortmeldung();
    let s = signAgain(must(startNewVersion(complete, 'person')));
    expect(stateOf(s, 'person')?.version).toBe(2);
    s = must(reopen(s, 'person'));
    expect(dropDraftQuestion(s, 'person')).toContain(
      'Achtung: Diese Fassung war schon abgeschlossen. Alle Angaben darin gehen verloren, auch die damals abgeschlossenen. Die abgeschlossene Fassung 1 bleibt unverändert und gilt weiter.',
    );
    s = drop(s, 'person');
    expect(s.questionnaire).toEqual(complete.questionnaire);
    expect(s.acknowledged.person).toEqual(NOTICES);
    s = drop(must(reopen(s, 'person')), 'person');
    expect(latestSealed(s.questionnaire, 'person')).toBeUndefined();
    expect(s.acknowledged.person).toBeUndefined();
  });

  it('does not keep the confirmations of the version taken back', () => {
    // From a file: the second version was begun here, the first one was not.
    const second = must(startNewVersion(opened(completeSofortmeldung().questionnaire), 'person'));
    let s = signAgain(NOTICES.reduce((next, id) => acknowledge(next, id, true), second));
    s = drop(must(reopen(s, 'person')), 'person');
    expect(s.acknowledged.person).toBeUndefined();
    expect(latestSealed(s.questionnaire, 'person')?.seal?.payload.version).toBe(1);
  });
});

it('refuses without a draft and changes nothing then', () => {
  expect(dropDraft(completeSofortmeldung(), 'person')).toMatchObject({
    ok: false,
    message: 'Für diese Rolle gibt es keinen Entwurf, der bearbeitet werden kann.',
  });
  expect(dropDraft(employerOnly(), 'person')).toMatchObject({ ok: false });
});
